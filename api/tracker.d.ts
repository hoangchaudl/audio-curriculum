export function createHandler(options: { key?: string; firestore?: string; fetchReport?: typeof fetch; now?: () => Date }): (req: any, res: any) => Promise<void>;
declare const handler: ReturnType<typeof createHandler>;
export default handler;
