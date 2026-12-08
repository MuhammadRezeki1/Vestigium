export function organizationLabel(name: string | null | undefined): string {
  return name?.replace(/\s+demo$/i, '') || 'FleetOps';
}
