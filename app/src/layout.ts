// Only the user's preferred widths are persisted. A small window may temporarily
// display narrower panels without overwriting the layout for a larger display.
(() => {
  type Side = 'left' | 'right';
  type Widths = Record<Side, number>;
  const workspace = document.getElementById('workspace')!;
  const dividers = {
    left: document.getElementById('left-divider')!,
    right: document.getElementById('right-divider')!
  };
  const sides = ['left', 'right'] as const;
  const key = 'orcaver.panelWidths.v1';
  let preferred: Partial<Widths> = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    for (const side of sides) {
      if (Number.isSafeInteger(saved?.[side]) && saved[side] > 0) preferred[side] = saved[side];
    }
  } catch { /* Storage may be unavailable. Use the default layout. */ }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(preferred)); }
    catch { /* Keep the current layout for the rest of this session. */ }
  }

  let widths: Widths;
  let minimum: Widths;
  let sideBudget: number;
  const opposite = (side: Side) => side === 'left' ? 'right' : 'left';
  const maximum = (side: Side) => sideBudget - widths[opposite(side)];
  function draw() {
    for (const side of sides) {
      const width = widths[side];
      workspace.style.setProperty('--' + side, width + 'px');
      const bar = dividers[side];
      bar.setAttribute('aria-valuemin', String(minimum[side]));
      bar.setAttribute('aria-valuemax', String(maximum(side)));
      bar.setAttribute('aria-valuenow', String(width));
      bar.setAttribute('aria-valuetext', width + ' ピクセル');
      bar.dataset.width = width + ' px';
    }
  }

  function fitLayout() {
    const space = workspace.clientWidth - dividers.left.offsetWidth - dividers.right.offsetWidth;
    minimum = { left: Math.min(174, Math.floor(space * .22)), right: Math.min(190, Math.floor(space * .24)) };
    sideBudget = space - Math.min(320, Math.floor(space * .36));
    const left = Math.max(minimum.left, preferred.left ?? Math.min(256, Math.round(space * .23)));
    const right = Math.max(minimum.right, preferred.right ?? Math.min(330, Math.round(space * .27)));
    widths = { left, right };
    if (left + right > sideBudget) {
      const spare = sideBudget - minimum.left - minimum.right;
      const share = (left - minimum.left) / (left + right - minimum.left - minimum.right);
      widths.left = minimum.left + Math.round(spare * share);
      widths.right = sideBudget - widths.left;
    }
    draw();
  }

  function adjust(side: Side, width: number) {
    widths[side] = Math.round(Math.max(minimum[side], Math.min(maximum(side), width)));
    draw();
  }

  for (const side of sides) {
    const bar = dividers[side];
    const direction = side === 'left' ? 1 : -1;
    let drag: { id: number; x: number; width: number } | undefined;
    bar.title = 'ドラッグまたは左右キーで幅を調整。ダブルクリックで標準幅に戻す';
    bar.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || drag) return;
      event.preventDefault();
      bar.focus({ preventScroll: true });
      bar.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, width: widths[side] };
      bar.classList.add('dragging');
    });
    bar.addEventListener('pointermove', event => {
      if (drag?.id === event.pointerId) adjust(side, drag.width + direction * (event.clientX - drag.x));
    });
    bar.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      adjust(side, drag.width + direction * (event.clientX - drag.x));
      if (widths[side] !== drag.width) {
        preferred = { ...widths };
        save();
      }
    });
    bar.addEventListener('lostpointercapture', () => {
      drag = undefined;
      bar.classList.remove('dragging');
      fitLayout();
    });
    bar.addEventListener('dblclick', () => {
      delete preferred[side];
      fitLayout();
      save();
    });
    bar.addEventListener('keydown', event => {
      if (drag || event.ctrlKey || event.altKey || event.metaKey) return;
      const step = direction * (event.shiftKey ? 32 : 8);
      const targets: Record<string, number> = {
        ArrowLeft: widths[side] - step, ArrowRight: widths[side] + step,
        Home: minimum[side], End: maximum(side)
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      adjust(side, targets[event.key]);
      preferred = { ...widths };
      save();
    });
  }
  document.getElementById('reset-widths')!.addEventListener('click', () => {
    preferred = {};
    fitLayout();
    save();
  });
  fitLayout();
  new ResizeObserver(fitLayout).observe(workspace);
})();
