export function createCron(options: { secret?: string; account?: string; feedUrl?: string; firestore?: string; getToken?: (json: string) => Promise<string>; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response> }): (req: any, res: any) => Promise<void>;
export function runSync(options: { feedUrl?: string; token: string; firestore: string; fetchFeed?: (url: string, init?: RequestInit) => Promise<Response>; now?: () => Date }): Promise<{ status: string; applied?: number; review?: number; error?: string }>;
export const DATABASE: string;
export function serviceToken(json: string, fetchImpl?: typeof fetch): Promise<string>;
export function fields(o: object): Record<string, unknown>;
export function store(base: string, token: string): {
  name: (path: string) => string;
  get: (path: string) => Promise<any>;
  list: (collection: string) => Promise<any[]>;
  commit: (writes: object[]) => Promise<unknown>;
};
declare const handler: ReturnType<typeof createCron>;
export default handler;
