import type * as Monaco from 'monaco-editor';

let registered = false;

export function registerVerilogLanguage(monaco: typeof Monaco): void {
  if (registered) return;
  registered = true;

  monaco.languages.register({ id: 'verilog', extensions: ['.v', '.vh', '.sv', '.svh'] });

  monaco.languages.setMonarchTokensProvider('verilog', {
    keywords: [
      'module', 'endmodule', 'input', 'output', 'inout', 'wire', 'reg', 'logic', 'bit',
      'integer', 'real', 'time', 'parameter', 'localparam', 'assign', 'always', 'always_comb',
      'always_ff', 'always_latch', 'initial', 'begin', 'end', 'if', 'else', 'case', 'casex',
      'casez', 'endcase', 'default', 'for', 'while', 'repeat', 'forever', 'posedge', 'negedge',
      'function', 'endfunction', 'task', 'endtask', 'generate', 'endgenerate', 'genvar',
      'typedef', 'enum', 'struct', 'packed', 'signed', 'unsigned', 'supply0', 'supply1',
    ],
    systemTasks: [
      '$display', '$write', '$monitor', '$strobe', '$finish', '$stop', '$time', '$realtime',
      '$dumpfile', '$dumpvars', '$dumpoff', '$dumpon', '$readmemh', '$readmemb', '$random', '$urandom',
    ],
    operators: ['<=', '>=', '===', '!==', '==', '!=', '&&', '||', '<<', '>>', '<<<', '>>>', '&', '|', '^', '~', '+', '-', '*', '/', '%', '?:'],
    tokenizer: {
      root: [
        [/`[a-zA-Z_]\w*/, 'keyword.directive'],
        [/\$[a-zA-Z_]\w*/, { cases: { '@systemTasks': 'support.function', '@default': 'support.function' } }],
        [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
        [/\/\/.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/\d*'[sS]?[bB][01xXzZ_?]+/, 'number.binary'],
        [/\d*'[sS]?[hH][0-9a-fA-FxXzZ_?]+/, 'number.hex'],
        [/\d*'[sS]?[oO][0-7xXzZ_?]+/, 'number.octal'],
        [/\d*'[sS]?[dD][0-9_]+/, 'number'],
        [/\d+/, 'number'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/[{}()\[\]]/, '@brackets'],
        [/[;:,]/, 'delimiter'],
      ],
      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],
    },
  });

  monaco.languages.setLanguageConfiguration('verilog', {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
      ['begin', 'end'],
    ],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"' },
    ],
    folding: {
      markers: {
        start: /^\s*(module|begin|case|function|task|generate)\b/,
        end: /^\s*(endmodule|end|endcase|endfunction|endtask|endgenerate)\b/,
      },
    },
  });

  monaco.languages.registerCompletionItemProvider('verilog', {
    provideCompletionItems: (model, position) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const snippets = [
        {
          label: 'module',
          insertText: 'module ${1:my_module} (\n\tinput  wire ${2:clk},\n\tinput  wire ${3:rst_n},\n\toutput reg  ${4:q}\n);\n\t$0\nendmodule',
          detail: 'Verilog module skeleton',
        },
        {
          label: 'always_posedge',
          insertText: 'always @(posedge ${1:clk}) begin\n\tif (!${2:rst_n}) begin\n\t\t$0\n\tend else begin\n\t\t\n\tend\nend',
          detail: 'Synchronous clocked flip-flop block',
        },
        {
          label: 'always_comb',
          insertText: 'always @(*) begin\n\t$0\nend',
          detail: 'Combinational always block',
        },
        {
          label: 'dumpvars',
          insertText: '\\$dumpfile("dump.vcd");\n\\$dumpvars(0, ${1:tb_top});',
          detail: 'VCD waveform recording',
        },
      ];
      return {
        suggestions: snippets.map((s) => ({
          label: s.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: s.insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: s.detail,
          range,
        })),
      };
    },
  });

  monaco.editor.defineTheme('verilogtutor-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '38bdf8', fontStyle: 'bold' },
      { token: 'keyword.directive', foreground: 'f59e0b' },
      { token: 'support.function', foreground: '34d399' },
      { token: 'number.binary', foreground: 'c084fc' },
      { token: 'number.hex', foreground: 'c084fc' },
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
    ],
    colors: {
      'editor.background': '#0d1117',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#22d3ee',
      'editor.lineHighlightBackground': '#161b22',
      'editorCursor.foreground': '#22d3ee',
    },
  });
}

export interface ParsedVerilogModule {
  name: string;
  ports: Array<{ direction: string; width: string; name: string }>;
  params: Array<{ name: string; defaultVal: string }>;
}

export function extractVerilogModules(source: string): ParsedVerilogModule[] {
  const modules: ParsedVerilogModule[] = [];
  const cleanSource = source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  const modRegex = /\bmodule\s+([a-zA-Z_]\w*)\s*(?:#\s*\(([\s\S]*?)\))?\s*(?:\(([\s\S]*?)\))?\s*;([\s\S]*?)\bendmodule\b/g;
  let match: RegExpExecArray | null;
  while ((match = modRegex.exec(cleanSource)) !== null) {
    const name = match[1];
    const paramBlock = match[2] || '';
    const portBlock = match[3] || '';
    const modBody = match[4] || '';
    const params: Array<{ name: string; defaultVal: string }> = [];
    for (const p of paramBlock.split(',')) {
      const pm = p.match(/(?:parameter|localparam)?\s*([a-zA-Z_]\w*)\s*=\s*([^\s,]+)/);
      if (pm) params.push({ name: pm[1], defaultVal: pm[2] });
    }
    const ports: Array<{ direction: string; width: string; name: string }> = [];
    for (const rawItem of portBlock.split(',')) {
      const clean = rawItem.trim();
      if (!clean) continue;
      const portM = clean.match(/\b(input|output|inout)\b(?:\s+(?:wire|reg|logic|signed))*\s*(\[[^\]]+\])?\s*([a-zA-Z_]\w*)$/);
      if (portM) {
        ports.push({ direction: portM[1], width: portM[2] || '1', name: portM[3] });
      } else {
        const tail = clean.match(/([a-zA-Z_]\w*)$/);
        if (tail) {
          const pname = tail[1];
          if (ports.length > 0 && /\b(input|output|inout)\b/.test(portBlock)) {
            const prev = ports[ports.length - 1];
            ports.push({ direction: prev.direction, width: prev.width, name: pname });
          } else {
            const bodyM = modBody.match(
              new RegExp(`\\b(input|output|inout)\\b(?:\\s+(?:wire|reg|logic|signed))*\\s*(\\[[^\\]]+\\])?[^;]*\\b${pname}\\b`),
            );
            if (bodyM) {
              ports.push({ direction: bodyM[1], width: bodyM[2] || '1', name: pname });
            }
          }
        }
      }
    }
    modules.push({ name, ports, params });
  }
  return modules;
}

export interface ParsedVerilogSignal {
  kind: string;
  width: string;
  name: string;
}

export function extractVerilogSignals(source: string): ParsedVerilogSignal[] {
  const signals: ParsedVerilogSignal[] = [];
  const seen = new Set<string>();
  for (const line of source.split(/\r?\n/)) {
    const clean = line.replace(/\/\/.*$/, '').trim();
    const m = clean.match(/^(wire|reg|logic|integer)\s+(?:signed\s+)?(\[[^\]]+\])?\s*([a-zA-Z_][\w,\s]*);/);
    if (!m) continue;
    const kind = m[1];
    const width = m[2] || '1';
    for (const rawName of m[3].split(',')) {
      const name = rawName.split('=')[0].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        signals.push({ kind, width, name });
      }
    }
  }
  return signals;
}
