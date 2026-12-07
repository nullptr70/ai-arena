import { BOT_SOURCES } from '@arena/bots';
import template from './system.md' with { type: 'text' };
import api from '../../../../docs/api.md' with { type: 'text' };
import theme from '../../../../docs/theme.md' with { type: 'text' };

const sections: Record<string, string> = { API: api, THEME: theme, RUSHER: BOT_SOURCES.rusher!, GUARD: BOT_SOURCES.guard! };
export const systemPrompt = template.replace(/\{\{(API|THEME|RUSHER|GUARD)\}\}/g, (_, name: string) => sections[name]!);
