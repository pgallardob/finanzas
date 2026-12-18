// The reviewed upgrade is extracted from the authoritative schema, not copied.
export function unitStateUpgradeSql(schema: string): string {
  const block = /-- BEGIN UNIT STATE UPGRADE\r?\n([\s\S]+?)-- END UNIT STATE UPGRADE/.exec(schema)?.[1];
  if (!block) throw new Error('Unit state upgrade block is missing');
  return `BEGIN;\nSET LOCAL search_path TO public;\n${block}\nCOMMIT;`;
}
