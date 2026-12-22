-- Fase 4.7, entrega A (spec 0012): o ciclo acompanha o periodo da mensalidade, nao o mes do calendario.
-- Ciclo (ano, mes) de uma assinatura que comeca no dia D vai do dia D daquele mes ate a vespera do dia D do mes seguinte.
-- Aditiva: a versao anterior do app insere o ciclo sem as datas e o gatilho as preenche.
-- Reversao: prisma/rollback/20261223100000_fase47_ciclo.down.sql

ALTER TABLE "editorial_cycles" ADD COLUMN "starts_on" DATE;
ALTER TABLE "editorial_cycles" ADD COLUMN "ends_on" DATE;

-- Dia D do mes pedido; meses sem o dia D usam o ultimo dia.
CREATE FUNCTION cycle_anchor(p_year int, p_month int, p_day int) RETURNS date
  LANGUAGE sql IMMUTABLE AS $$
  SELECT LEAST(
    make_date(p_year, p_month, 1) + (p_day - 1),
    (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date)
$$;

CREATE FUNCTION editorial_cycles_period() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  d int;
  nxt date;
BEGIN
  IF NEW.starts_on IS NULL OR NEW.ends_on IS NULL THEN
    SELECT EXTRACT(day FROM starts_on)::int INTO d FROM subscriptions WHERE id = NEW.subscription_id AND client_id = NEW.client_id;
    d := COALESCE(d, 1);
    nxt := (make_date(NEW.year, NEW.month, 1) + interval '1 month')::date;
    NEW.starts_on := cycle_anchor(NEW.year, NEW.month, d);
    NEW.ends_on := cycle_anchor(EXTRACT(year FROM nxt)::int, EXTRACT(month FROM nxt)::int, d) - 1;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER editorial_cycles_period BEFORE INSERT ON editorial_cycles
  FOR EACH ROW EXECUTE FUNCTION editorial_cycles_period();
ALTER TABLE editorial_cycles ENABLE ALWAYS TRIGGER editorial_cycles_period;

-- Preenche os ciclos existentes (inclusive encerrados: so as colunas novas).
ALTER TABLE editorial_cycles DISABLE TRIGGER editorial_cycles_guard;
UPDATE editorial_cycles c SET
  starts_on = cycle_anchor(c.year, c.month, EXTRACT(day FROM s.starts_on)::int),
  ends_on = cycle_anchor(
    EXTRACT(year FROM make_date(c.year, c.month, 1) + interval '1 month')::int,
    EXTRACT(month FROM make_date(c.year, c.month, 1) + interval '1 month')::int,
    EXTRACT(day FROM s.starts_on)::int) - 1
  FROM subscriptions s
 WHERE s.id = c.subscription_id AND s.client_id = c.client_id;
ALTER TABLE editorial_cycles ENABLE ALWAYS TRIGGER editorial_cycles_guard;

ALTER TABLE "editorial_cycles" ALTER COLUMN "starts_on" SET NOT NULL;
ALTER TABLE "editorial_cycles" ALTER COLUMN "ends_on" SET NOT NULL;
ALTER TABLE "editorial_cycles" ADD CONSTRAINT "editorial_cycles_period_check" CHECK ("ends_on" >= "starts_on" AND "ends_on" - "starts_on" <= 61);
GRANT UPDATE ("starts_on", "ends_on") ON editorial_cycles TO nexo_app;
