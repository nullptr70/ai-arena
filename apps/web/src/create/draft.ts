export interface Draft {
  tactic: string;
  previousCode?: string;
  parentId?: string;
  versionNumber?: number;
}

export function updateTactic(draft: Draft, tactic: string, source: 'typing' | 'fresh'): Draft {
  if (source === 'fresh') return { tactic };
  return { ...draft, tactic: [...tactic].slice(0, 1000).join('') };
}
