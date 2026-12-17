import React from 'react';

interface Props {
  rx: number[];
  tx: number[];
  height?: number;
}

export const Sparkline: React.FC<Props> = ({ rx, tx, height = 34 }) => {
  const width = 280;
  const maxVal = Math.max(1024, ...rx, ...tx);

  const toPath = (arr: number[]) => {
    if (arr.length < 2) return '';
    return arr
      .map((v, i) => {
        const x = (i / (arr.length - 1)) * width;
        const y = height - Math.min(1, v / maxVal) * (height - 4) - 2;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-9 overflow-visible">
      <line x1="0" y1={height - 1} x2={width} y2={height - 1} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
      <path d={toPath(rx)} fill="none" stroke="#34d399" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d={toPath(tx)} fill="none" stroke="#38bdf8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};
