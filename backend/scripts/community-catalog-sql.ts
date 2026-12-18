export function communityCatalogUpgradeSql(schema: string): string {
  const block = /-- BEGIN COMMUNITY CATALOG UPGRADE\r?\n([\s\S]+?)-- END COMMUNITY CATALOG UPGRADE/.exec(schema)?.[1];
  if (!block) throw new Error('Community catalog upgrade block is missing');
  return `BEGIN;\nSET LOCAL search_path TO public;\n${block}\nCOMMIT;`;
}
