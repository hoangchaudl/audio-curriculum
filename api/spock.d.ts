export function createHandler(options: { feedUrl?: string; firestore?: string; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response>; now?: () => Date }): (req: any, res: any) => Promise<void>;
export function readFeed(options: { feedUrl?: string; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response>; now?: () => Date }): Promise<any>;
declare const handler: ReturnType<typeof createHandler>;
export default handler;
