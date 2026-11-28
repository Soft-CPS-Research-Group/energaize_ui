export function communityDisplayName(name: string): string {
  switch (name.trim().toLowerCase()) {
    case 'demflex operacional':
      return 'DEMFLEX';
    case 'demflex integral v1':
      return 'Integral V1';
    default:
      return name;
  }
}
