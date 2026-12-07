import stdlib from './stdlib.js?raw' with { type: 'text' };

export const STDLIB_SOURCE: string = stdlib;
export { DEFAULT_LIMITS, loadSandbox } from './sandbox.ts';
export { runSandboxedMatch } from './match.ts';
export type {
  SandboxLimits, BotErrorKind, BotError, TickResult, BotRunner, CreateBotOptions, Sandbox,
} from './sandbox.ts';
