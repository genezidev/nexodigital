// Rotulos em portugues para as acoes registradas na auditoria. Acao desconhecida mostra o codigo (nunca esconde).
const LABELS: Record<string, string> = {
  "client.created": "Cliente criado",
  "client.purged": "Cliente excluído definitivamente",
  "plan.purged": "Plano excluído definitivamente",
  "plan.updated": "Plano editado",
  "subscription.purged": "Assinatura excluída definitivamente",
  "invitation.created": "Convite criado",
  "invitation.accepted": "Convite aceito",
  "invitation.revoked": "Convite revogado",
  "member.blocked": "Conta bloqueada",
  "member.unblocked": "Conta desbloqueada",
  "member.sessions_revoked": "Sessões encerradas",
  "member.temp_password_set": "Senha temporária criada",
  "member.reset_link_sent": "Link de nova senha enviado por e-mail",
  "member.reset_link_failed": "Falha ao enviar o link de nova senha",
  "support.started": "Suporte: acesso como a pessoa aberto",
  "support.ended": "Suporte: acesso encerrado",
  "media_link.created": "Link de mídia adicionado",
  "media_link.removed": "Link de mídia removido",
  "team.invited": "Colaborador convidado pelo dono do cliente",
  "team.invitation_revoked": "Convite de colaborador revogado pelo dono",
  "team.permissions_changed": "Permissões de colaborador alteradas pelo dono",
  "team.member_deactivated": "Colaborador desativado pelo dono",
  "team.member_reactivated": "Colaborador reativado pelo dono",
};

export const auditLabel = (action: string): string => LABELS[action] ?? action;
