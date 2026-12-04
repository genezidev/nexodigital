import { systemContextForMaintenance } from "@/server/authorization/context";
import type { Db } from "@/server/db/client";
import { withSystem } from "@/server/db/scope";

// Lembretes automaticos de pendencias paradas (spec 0008). Rodam na tarefa diaria, como sistema, com o "hoje" no fuso de
// cada cliente. Quem recebe e decidido no banco (notification_recipients). Repetir a tarefa no mesmo dia nao duplica:
// a repeticao e controlada por `item_followups` e as demais por chave unica por pessoa.

export const APPROVAL_AFTER_DAYS = 2;
export const APPROVAL_AGENCY_AFTER_DAYS = 5;
export const RECORDING_AFTER_DAYS = 3;
export const REPEAT_EVERY_DAYS = 3;
export const MAX_PER_ITEM = 3;
export const CYCLE_WARNING_DAYS = 5;

/** Cria os avisos do dia e devolve quantos nasceram. */
export async function createFollowUps(db: Db, now: Date = new Date()): Promise<number> {
  return withSystem(db, systemContextForMaintenance(), async (tx) => {
    // Aprovacao parada e gravacao pendente: so conta para o prazo o tempo na situacao atual.
    const waiting = await tx.$executeRaw`
      WITH waiting AS (
        SELECT 'contents'::text AS area, x.id, x.client_id, x.title, c.name AS client_name, c.timezone,
               COALESCE(x.status_since, x.updated_at) AS since, 'APPROVAL'::text AS reason
          FROM contents x JOIN clients c ON c.id = x.client_id
         WHERE c.status = 'ACTIVE' AND x.status = 'AGUARDANDO_APROVACAO' AND x.visibility = 'COMPARTILHADO'
        UNION ALL
        SELECT 'scripts', x.id, x.client_id, x.title, c.name, c.timezone, COALESCE(x.status_since, x.updated_at), 'APPROVAL'
          FROM scripts x JOIN clients c ON c.id = x.client_id
         WHERE c.status = 'ACTIVE' AND x.status = 'AGUARDANDO_APROVACAO' AND x.content_id IS NULL
        UNION ALL
        SELECT 'scripts', x.id, x.client_id, x.title, c.name, c.timezone, COALESCE(x.status_since, x.updated_at), 'RECORDING'
          FROM scripts x JOIN clients c ON c.id = x.client_id
         WHERE c.status = 'ACTIVE' AND x.status = 'AGUARDANDO_GRAVACAO'
           AND NOT EXISTS (SELECT 1 FROM recordings r WHERE r.script_id = x.id
                 AND (r.status = 'ENVIADA' OR (r.status = 'RECEBIDA' AND r.submitted_at >= COALESCE(x.status_since, x.updated_at))))
      ), due AS (
        SELECT w.*, k.kind, k.audience, (${now}::timestamptz AT TIME ZONE w.timezone)::date AS today,
               ((${now}::timestamptz AT TIME ZONE w.timezone)::date - (w.since AT TIME ZONE w.timezone)::date) AS days
          FROM waiting w
          JOIN (VALUES ('APPROVAL_CLIENT', 'APPROVAL', 'CLIENT_APPROVERS', ${APPROVAL_AFTER_DAYS}::int),
                       ('APPROVAL_AGENCY', 'APPROVAL', 'AGENCY', ${APPROVAL_AGENCY_AFTER_DAYS}::int),
                       ('RECORDING', 'RECORDING', 'CLIENT_ALL', ${RECORDING_AFTER_DAYS}::int)) AS k(kind, reason, audience, after_days)
            ON k.reason = w.reason
         WHERE (${now}::timestamptz AT TIME ZONE w.timezone)::date - (w.since AT TIME ZONE w.timezone)::date >= k.after_days
      ), claimed AS (
        INSERT INTO item_followups AS f (kind, entity_id, since, sent, last_on)
        SELECT kind, id, since, 1, today FROM due
        ON CONFLICT (kind, entity_id) DO UPDATE
           SET sent = CASE WHEN f.since = excluded.since THEN f.sent + 1 ELSE 1 END, since = excluded.since, last_on = excluded.last_on
         WHERE f.since <> excluded.since OR (f.sent < ${MAX_PER_ITEM}::int AND excluded.last_on - f.last_on >= ${REPEAT_EVERY_DAYS}::int)
        RETURNING f.kind, f.entity_id, f.since, f.sent
      )
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, d.client_id, left(d.client_name, 120),
             CASE WHEN d.reason = 'RECORDING' THEN 'RECORDING_PENDING' ELSE 'APPROVAL_PENDING' END,
             CASE d.kind WHEN 'APPROVAL_CLIENT' THEN 'Ainda falta a sua aprovação'
                         WHEN 'APPROVAL_AGENCY' THEN 'Aprovação do cliente parada'
                         ELSE 'Gravação pendente' END,
             left(CASE WHEN d.kind = 'APPROVAL_AGENCY' THEN 'Há ' || d.days::text || ' dias: ' || d.title ELSE d.title END, 200),
             CASE WHEN d.kind = 'APPROVAL_AGENCY' THEN '/admin/' || d.area || '/' || d.id::text || '?client=' || d.client_id::text
                  ELSE '/portal/' || d.area || '/' || d.id::text END,
             CASE WHEN d.area = 'contents' THEN 'content' ELSE 'script' END, d.id::text,
             'fu:' || d.kind || ':' || d.id::text || ':' || (extract(epoch FROM d.since) * 1000)::bigint::text || ':' || c.sent::text
        FROM claimed c JOIN due d ON d.kind = c.kind AND d.id = c.entity_id
       CROSS JOIN LATERAL notification_recipients(d.client_id, d.audience) r
      ON CONFLICT DO NOTHING`;

    const meetings = await tx.$executeRaw`
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, m.client_id, left(c.name, 120), 'MEETING_TOMORROW', 'Reunião amanhã',
             left(to_char(m.starts_at AT TIME ZONE c.timezone, 'HH24:MI') || ' · ' || m.title, 200),
             CASE WHEN a.audience = 'AGENCY' THEN '/admin/meetings?client=' || m.client_id::text ELSE '/portal/meetings' END,
             'meeting', m.id::text, 'mt:' || m.id::text || ':' || (m.starts_at AT TIME ZONE c.timezone)::date::text
        FROM meetings m JOIN clients c ON c.id = m.client_id
       CROSS JOIN (VALUES ('CLIENT_ALL'), ('AGENCY')) AS a(audience)
       CROSS JOIN LATERAL notification_recipients(m.client_id, a.audience) r
       WHERE c.status = 'ACTIVE' AND m.status = 'AGENDADA' AND m.visibility = 'COMPARTILHADO'
         AND (m.starts_at AT TIME ZONE c.timezone)::date = (${now}::timestamptz AT TIME ZONE c.timezone)::date + 1
      ON CONFLICT DO NOTHING`;

    const cycles = await tx.$executeRaw`
      WITH ending AS (
        SELECT y.id, y.client_id, c.name AS client_name, y.month, y.year, y.quota,
               ((make_date(y.year, y.month, 1) + interval '1 month - 1 day')::date - (${now}::timestamptz AT TIME ZONE c.timezone)::date) AS days_left,
               (SELECT count(*) FROM contents x WHERE x.cycle_id = y.id AND x.counts_toward_quota AND NOT x.is_bonus AND x.status IN ('PUBLICADO', 'ANALISADO'))::int AS published
          FROM editorial_cycles y JOIN clients c ON c.id = y.client_id
         WHERE c.status = 'ACTIVE' AND y.status = 'ABERTO' AND y.quota > 0
      )
      INSERT INTO notifications (user_id, client_id, client_name, type, title, detail, href, entity_type, entity_id, dedup_key)
      SELECT r.user_id, e.client_id, left(e.client_name, 120), 'CYCLE_ENDING', 'Ciclo perto do fim',
             left(lpad(e.month::text, 2, '0') || '/' || e.year::text || ': ' || e.published::text || ' de ' || e.quota::text || ' entregas publicadas; '
                  || CASE WHEN e.days_left = 0 THEN 'termina hoje.' ELSE 'faltam ' || e.days_left::text || ' dia(s).' END, 200),
             '/admin/subscriptions?client=' || e.client_id::text, 'cycle', e.id::text, 'cy:' || e.id::text
        FROM ending e CROSS JOIN LATERAL notification_recipients(e.client_id, 'AGENCY') r
       WHERE e.days_left BETWEEN 0 AND ${CYCLE_WARNING_DAYS}::int AND e.published < e.quota
      ON CONFLICT DO NOTHING`;

    return waiting + meetings + cycles;
  });
}
