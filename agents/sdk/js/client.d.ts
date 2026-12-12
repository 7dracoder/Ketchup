// Types for client.js, so TypeScript games can use the SDK directly.
export type Message = Record<string, any>;

export interface ClientOptions {
  url?: string;
  onPracticeRun?: ((run: Message) => Promise<Message> | Message) | null;
  onMessage?: ((msg: Message) => void) | null;
  WebSocket?: unknown;
  bufferBeforeConnect?: boolean;
}

export class Client {
  constructor(setup: Message, options?: ClientOptions);
  setup: Message;
  matchId: string;
  behaviour: Message;
  pending: Message | null;
  update: Message | null;
  values: Record<string, number>;
  labels: Record<string, string>;
  lastRead: Message | null;
  errors: Message[];
  connect(readyTimeoutMs?: number, url?: string): Promise<boolean>;
  close(): void;
  t(): number;
  event(name: string, opts?: { round?: number; by?: string; data?: Message; picked?: Record<string, string>; byRule?: string[]; t?: number }): void;
  frames(opts?: { round?: number; views?: Message; t?: number }): void;
  roundEnd(opts?: { round?: number; winner?: string; how?: string; score?: Record<string, number>; brk?: boolean; stats?: Message; t?: number }): void;
  startRound(): Message;
  pick(npc: string, decision: string, legal: string[], facts?: Record<string, unknown>): [string, boolean];
  send(msg: Message): void;
}
