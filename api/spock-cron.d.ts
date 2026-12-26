export function createCron(options: { secret?: string; account?: string; feedUrl?: string; firestore?: string; getToken?: (json: string) => Promise<string>; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response> }): (req: any, res: any) => Promise<void>;
export function runSync(options: { feedUrl?: string; token: string; firestore: string; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response>; now?: () => Date }): Promise<{ status: string; applied?: number; review?: number; error?: string }>;
declare const handler: ReturnType<typeof createCron>;
export default handler;
