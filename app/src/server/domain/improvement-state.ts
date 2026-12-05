// Regras puras das melhorias (spec 0005, P3). O banco repete a maquina de status (gatilho improvements_guard); aqui ficam as
// regras que a tela e o servico usam para oferecer so o que e permitido e para escrever mensagens claras.

export type ImprovementCategory = "CONTRATADO" | "BONUS" | "ADICIONAL";
export type ImprovementStatus = "PLANEJADA" | "EM_ANDAMENTO" | "CONCLUIDA" | "CANCELADA";
export type ImprovementVisibility = "INTERNO" | "COMPARTILHADO";

export const CATEGORY_LABEL: Record<ImprovementCategory, string> = { CONTRATADO: "Contratado", BONUS: "Bônus", ADICIONAL: "Adicional" };
export const STATUS_LABEL: Record<ImprovementStatus, string> = { PLANEJADA: "Planejada", EM_ANDAMENTO: "Em andamento", CONCLUIDA: "Concluída", CANCELADA: "Cancelada" };

const NEXT: Record<ImprovementStatus, readonly ImprovementStatus[]> = {
  PLANEJADA: ["EM_ANDAMENTO", "CONCLUIDA", "CANCELADA"],
  EM_ANDAMENTO: ["PLANEJADA", "CONCLUIDA", "CANCELADA"],
  CONCLUIDA: [],
  CANCELADA: ["PLANEJADA"],
};

export const nextStatuses = (from: ImprovementStatus): readonly ImprovementStatus[] => NEXT[from];
export const canMove = (from: ImprovementStatus, to: ImprovementStatus): boolean => NEXT[from].includes(to);

/** O cliente ve a melhoria compartilhada em qualquer situacao, menos cancelada (spec 0011; a RLS do banco repete a regra). */
export const visibleToClient = (i: { status: ImprovementStatus; visibility: ImprovementVisibility }): boolean => i.visibility === "COMPARTILHADO" && i.status !== "CANCELADA";

/** Concluida e compartilhada: o texto fica congelado (o que o cliente viu nao muda por baixo). */
export const isFrozen = (i: { status: ImprovementStatus; visibility: ImprovementVisibility }): boolean => i.status === "CONCLUIDA" && i.visibility === "COMPARTILHADO";
