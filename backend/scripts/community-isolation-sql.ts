export function communityIsolationUpgradeSql(schema: string): string {
  const block = /-- BEGIN COMMUNITY ISOLATION UPGRADE\r?\n([\s\S]+?)-- END COMMUNITY ISOLATION UPGRADE/.exec(schema)?.[1];
  if (!block) throw new Error('Community isolation upgrade block is missing');
  return `BEGIN;\nSET LOCAL search_path TO public;\n${block}\nCOMMIT;`;
}
