interface AuditActor {
  id: string;
  name: string;
}

let actor: AuditActor | null = null;

export function setAuditActor(user: { id: string; name: string } | null): void {
  actor = user ? { id: user.id, name: user.name } : null;
}

export function getAuditActor(): AuditActor | null {
  return actor;
}
