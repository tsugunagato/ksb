// Broken variants of the attachment code. Each must make the property check fail
// (`run.mjs --mutant=<name>`); a mutant that survives means the check has a blind spot.
export const MUTANTS = {
  'keep-dangling': {
    about: 'a deleted target no longer frees the end',
    file: 'src/lib/connectors.ts',
    find: 'if (!target || (moved && !freshlySet && targetStill)) delete line[key]',
    replace: 'if (target && moved && !freshlySet && targetStill) delete line[key]',
  },
  'detach-on-any-move': {
    about: 'an end comes loose whenever its point moves, even when its target moved it',
    file: 'src/lib/connectors.ts',
    find: 'if (!target || (moved && !freshlySet && targetStill)) delete line[key]',
    replace: 'if (!target || (moved && !freshlySet)) delete line[key]',
  },
  'no-follow': {
    about: 'attached ends are not moved to follow their target',
    file: 'src/lib/connectors.ts',
    find: '      Object.assign(line, lineBox(p1, p2))',
    replace: '      void p1, p2',
  },
  'wrong-side': {
    about: 'a fixed anchor resolves to the opposite side',
    file: 'src/lib/connectors.ts',
    find: "case 'n': return { x: r.x + r.w / 2, y: r.y }",
    replace: "case 'n': return { x: r.x + r.w / 2, y: r.y + r.h }",
  },
  'no-sync-on-commit': {
    about: 'the store stops re-syncing lines after an edit',
    file: 'src/store/store.ts',
    find: '    syncConnectors(d, doc, moved)\n',
    replace: '\n',
  },
  unrounded: {
    about: 'attached ends land on fractional coordinates instead of whole pixels',
    file: 'src/lib/connectors.ts',
    find: 'const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) })',
    replace: 'const round = (p: Point): Point => p',
  },
  'forget-dragged': {
    about: 'a drag judges "the target stayed put" frame by frame (the bug this check first found)',
    file: 'src/lib/connectors.ts',
    find: ' && !dragged?.has(bind.id)',
    replace: '',
  },
}
