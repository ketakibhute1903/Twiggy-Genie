import React from 'react';

export function MarkdownLite({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        const isBullet = /^[•*-]\s+/.test(line.trim());
        const content = isBullet ? line.trim().replace(/^[•*-]\s+/, '') : line;
        return (
          <p key={i} className={isBullet ? 'pl-3.5 relative' : ''}>
            {isBullet && (
              <span className="absolute left-0 top-0 text-orange-500 font-bold">•</span>
            )}
            {renderInline(content)}
          </p>
        );
      })}
    </div>
  );
}

function renderInline(input: string): React.ReactNode[] {
  const parts = input.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-zinc-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={idx} className="italic text-zinc-600">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-800 font-mono text-[0.82em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}
