import { getKatex } from './deps';
import { createMarkdownParser, parseMarkdown, type MathBlock } from './parser';
import { normalizeConfig, THEMES, THEME_VARS } from './themes';
import type { CoreExtensions, InkrollOptions, ScenePreset, SceneSpec } from './types';

function renderMathString(raw: string, display: boolean): string {
  const katexLib = getKatex();
  if (!katexLib || !katexLib.renderToString) return raw;

  let tex = raw;
  if (raw.startsWith('$$') && raw.endsWith('$$')) {
    tex = raw.slice(2, -2);
    display = true;
  } else if (raw.startsWith('\\[') && raw.endsWith('\\]')) {
    tex = raw.slice(2, -2);
    display = true;
  } else if (raw.startsWith('$') && raw.endsWith('$')) {
    tex = raw.slice(1, -1);
  } else if (raw.startsWith('\\(') && raw.endsWith('\\)')) {
    tex = raw.slice(2, -2);
  }

  try {
    return katexLib.renderToString(tex, { throwOnError: false, displayMode: display });
  } catch {
    return raw;
  }
}

export function processMath(root: HTMLElement, mathBlocks: MathBlock[]): void {
  if (!root.querySelectorAll) return;
  const spans = root.querySelectorAll('span');
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const names = span.getAttributeNames ? span.getAttributeNames() : [];
    let hit: RegExpExecArray | null = null;
    for (let k = 0; k < names.length; k++) {
      const mm = /^data-(m|md)(\d+)$/.exec(names[k]);
      if (mm) {
        hit = mm;
        break;
      }
    }
    if (!hit) continue;
    const block = mathBlocks[Number(hit[2])];
    if (!block) continue;
    const holder = document.createElement('span');
    holder.innerHTML = renderMathString(block.raw, block.display);
    span.replaceWith(holder);
  }
}

export function processImages(root: HTMLElement): void {
  const imgs = root.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    const wrap = document.createElement('span');
    wrap.className = 'md-img-wrap';
    if (img.parentNode) {
      img.parentNode.insertBefore(wrap, img);
      wrap.appendChild(img);
      if (img.alt) {
        const cap = document.createElement('span');
        cap.className = 'md-img-cap';
        cap.textContent = img.alt;
        wrap.appendChild(cap);
      }
    }
  }
}

export function processTables(root: HTMLElement): void {
  const tables = root.querySelectorAll('table');
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    const w = document.createElement('div');
    w.className = 'md-table-wrap';
    if (t.parentNode) {
      t.parentNode.insertBefore(w, t);
      w.appendChild(t);
    }
  }
}

export async function processMermaid(root: HTMLElement, extensions?: CoreExtensions): Promise<void> {
  if (!extensions?.mermaidRenderer) return;
  const blocks = root.querySelectorAll<HTMLElement>('.md-mermaid-block');
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const code = decodeURIComponent(b.getAttribute('data-mermaid-code') || '');
    if (code) {
      try {
        const svg = await extensions.mermaidRenderer(code);
        b.innerHTML = svg;
      } catch (err) {
        console.warn('Mermaid rendering failed', err);
      }
    }
  }
}

let sharedMdInstance: any = null;
function getSharedMd() {
  if (!sharedMdInstance) {
    sharedMdInstance = createMarkdownParser();
  }
  return sharedMdInstance;
}

function createCardFrame(
  cfg: ReturnType<typeof normalizeConfig>,
  theme: (typeof THEMES)[keyof typeof THEMES],
  vars: (typeof THEME_VARS)[keyof typeof THEME_VARS]
): HTMLElement {
  const card = document.createElement('div');
  card.className = `inkroll-card pad-${cfg.padding}`;
  card.setAttribute('data-inkroll-card', 'true');
  card.style.width = `${cfg.cardWidth}px`;
  card.style.backgroundColor = cfg.customBgColor || theme.bg;
  card.style.color = cfg.customTextColor || theme.text;
  card.style.borderRadius = `${cfg.borderRadius}px`;
  card.style.borderColor = theme.border;
  card.style.boxShadow = theme.shadow;

  for (const k in vars) {
    card.style.setProperty(k, vars[k]);
  }
  return card;
}

function createBodyContainer(cfg: ReturnType<typeof normalizeConfig>): HTMLElement {
  const body = document.createElement('div');
  const isCustomSize = typeof cfg.fontSize === 'number' && isFinite(cfg.fontSize);
  const legacySizeClass = typeof cfg.fontSize === 'string' && cfg.fontSize !== 'base' ? ` fs-${cfg.fontSize}` : '';
  body.className = `md-body md-font-${cfg.fontFamily}${legacySizeClass}${cfg.lineHeight !== 'relaxed' ? ` lh-${cfg.lineHeight}` : ''}`;
  if (isCustomSize) {
    body.style.fontSize = `${cfg.fontSize}px`;
  }
  return body;
}

function createFooter(text: string, position: 'bottom-center' | 'bottom-right' = 'bottom-right'): HTMLElement {
  const footer = document.createElement('div');
  footer.className = `card-footer ${position === 'bottom-center' ? 'center' : 'right'}`;
  const span = document.createElement('span');
  span.textContent = text;
  footer.appendChild(span);
  return footer;
}

export function buildCard(
  markdown: string,
  options?: InkrollOptions,
  extensions?: CoreExtensions
): HTMLElement {
  const cfg = normalizeConfig(options);
  const theme = THEMES[cfg.theme] || THEMES['classic-white'];
  const vars = THEME_VARS[cfg.theme] || THEME_VARS['classic-white'];

  const card = createCardFrame(cfg, theme, vars);

  if (cfg.showTitle && cfg.titleText) {
    const titleBox = document.createElement('div');
    titleBox.className = 'card-title';
    const titleH = document.createElement('h1');
    titleH.textContent = cfg.titleText;
    titleBox.appendChild(titleH);
    card.appendChild(titleBox);
  }

  const body = createBodyContainer(cfg);
  const { html, mathBlocks } = parseMarkdown(markdown, getSharedMd());
  body.innerHTML = html;

  processMath(body, mathBlocks);
  processImages(body);
  processTables(body);
  if (extensions?.mermaidRenderer) {
    void processMermaid(body, extensions);
  }

  card.appendChild(body);

  if (cfg.showWatermark && cfg.watermarkText) {
    card.appendChild(createFooter(cfg.watermarkText, cfg.watermarkPosition));
  }

  return card;
}

/**
 * 全球通用社交场景画幅规格表（可无限扩展）
 * 小红书标准：1242 × 1660 px（3:4 黄金画幅）
 * 朋友圈标准：1242 × 1242 px（1:1 方形画幅）
 * 幻灯片标准：1920 × 1080 px（16:9 横版画幅）
 * 竖屏海报：1080 × 1920 px（9:16 竖版画幅）
 */
export const SCENE_SPECS: Record<ScenePreset, SceneSpec> = {
  xiaohongshu: {
    id: 'xiaohongshu',
    name: '小红书卡片',
    shortName: '小红书',
    ratioLabel: '3:4',
    width: 414,
    height: 1660 / 3, // ~553.3333333333334
    exportWidth: 1242,
    exportHeight: 1660,
    description: '小红书 3:4 黄金图文规格 (1242×1660)',
  },
  weibo: {
    id: 'weibo',
    name: '微博卡片',
    shortName: '微博',
    ratioLabel: '3:4',
    width: 414,
    height: 1660 / 3, // ~553.3333333333334
    exportWidth: 1242,
    exportHeight: 1660,
    description: '微博 3:4 移动端黄金图文规格 (1242×1660)',
  },
  square: {
    id: 'square',
    name: '朋友圈卡片',
    shortName: '朋友圈',
    ratioLabel: '1:1',
    width: 414,
    height: 414,
    exportWidth: 1242,
    exportHeight: 1242,
    description: '朋友圈 / 社交媒体方形卡片 (1242×1242)',
  },
  slide: {
    id: 'slide',
    name: '横版幻灯',
    shortName: '幻灯片',
    ratioLabel: '16:9',
    width: 640,
    height: 360,
    exportWidth: 1920,
    exportHeight: 1080,
    description: 'X (Twitter) / Bluesky / 公众号 / 幻灯片 16:9 (1920×1080)',
  },
  story: {
    id: 'story',
    name: '竖屏海报',
    shortName: '海报',
    ratioLabel: '9:16',
    width: 360,
    height: 640,
    exportWidth: 1080,
    exportHeight: 1920,
    description: '快手 / 故事 / 竖屏海报 (1080×1920)',
  },
  custom: {
    id: 'custom',
    name: '自定义卡片',
    shortName: '自定义',
    ratioLabel: '自定义',
    width: 414,
    height: 1660 / 3,
    exportWidth: 1242,
    exportHeight: 1660,
    description: '自定义尺寸与比例',
  },
};

/**
 * 排版约束结构：帧(Frame) × 线原子(Line Atoms) × 约束(Constraints) × 均衡分配(Allocation)。
 *
 * - Frame：卡片几何（宽高、内边距、标题槽、页脚槽）全部来自场景规格与真实卡片样式，
 *   不同场景只是这组参数的投影，算法本身不感知场景。页脚槽恒定，与水印开关无关。
 * - Atomize：完整内容在真实帧中渲染一次，用 Range API 从真实渲染树读出每个行盒的精确
 *   位置——度量环境就是渲染环境，不存在第二个测量上下文，高度误差为零。
 *   不可拆块（标题/代码/表格/图片/公式/分割线/嵌入媒体）整块作为单原子。
 * - Constraints：断点只能落在相邻原子之间；标题类原子带 keep-with-next，不作页尾。
 * - Allocation：N = ⌈H ÷ 容量⌉，每页目标高度 = H ÷ N，在合法断点中取距目标最近者；
 *   最后一页装剩余、不足留白。页高按真实行高精确切分，构造上不溢出。
 * - Assemble：用 Range.extractContents 在行盒边界渐进切片，行内样式（加粗等）由浏览器
 *   原生正确闭合/重开；列表项跨页续排不显示 marker，ol 以原逻辑序号 start 续排。
 */

/** 页脚槽：由探测页脚实测高度决定，与水印开关无关，保证每页正文容量稳定一致 */
const FOOTER_PROBE_TEXT = 'probe';

/** 行盒判定阈值：行距远大于行内上下标（~ ^）造成的少量纵向偏移 */
const LINE_TOP_EPSILON = 10;

interface LayoutCut {
  /** 文本切点：文本节点；元素切点：切点之前的那个子元素节点 */
  node: Node;
  /** 文本切点的字符偏移（原始坐标）；元素切点为 BEFORE_ELEMENT */
  offset: number;
}

const BEFORE_ELEMENT = -1;

/**
 * 解析元素切点为（容器, 子节点索引）：切点存为"该元素之前"的节点引用，
 * 使用时常解析，天然免疫兄弟节点被先前裁切移除导致的索引漂移。
 */
function resolveElementCut(node: Node): { container: Node; offset: number } | null {
  const parent = node.parentNode;
  if (!parent) return null;
  return { container: parent, offset: Array.prototype.indexOf.call(parent.childNodes, node) };
}

interface LineAtom {
  /** 原子内容起点（exclusive 边界），即上一断点位置 */
  startCut: LayoutCut;
  top: number;
  bottom: number;
  /** 标题类原子：不得作为页尾（keep-with-next） */
  keepWithNext: boolean;
  /** 原子起点处"内容已开始"的 li 祖先数（这些 li 在续排页需隐藏 marker） */
  continuedLiCount: number;
}

function isAtomicBlockEl(el: HTMLElement, selector: string): boolean {
  try {
    if (el.matches?.(selector)) return true;
    return !!el.querySelector?.(selector);
  } catch {
    return false;
  }
}

export async function buildCardPages(
  markdown: string,
  options?: InkrollOptions,
  extensions?: CoreExtensions
): Promise<HTMLElement[]> {
  const cfg = normalizeConfig(options);
  const theme = THEMES[cfg.theme] || THEMES['classic-white'];
  const vars = THEME_VARS[cfg.theme] || THEME_VARS['classic-white'];

  const sceneKey = options?.scene || cfg.scene || 'xiaohongshu';
  const scene = SCENE_SPECS[sceneKey] || SCENE_SPECS.xiaohongshu;

  const targetWidth = scene.width;
  const targetHeight = scene.height;
  const exportTargetW = scene.exportWidth;
  const exportTargetH = scene.exportHeight;

  // 先构建卡片并等待异步图表完成
  const fullCard = buildCard(markdown, { ...options, cardWidth: targetWidth }, extensions);
  if (extensions?.mermaidRenderer) {
    await processMermaid(fullCard, extensions);
  }

  // 统一卡片为 flex 容器：正文自适应、页脚沉底，画幅严格统一
  const formatPagedCard = (card: HTMLElement) => {
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.boxSizing = 'border-box';
    card.style.width = `${targetWidth}px`;
    card.style.height = `${Math.round(targetHeight)}px`;
    card.style.minHeight = `${Math.round(targetHeight)}px`;
    card.style.maxHeight = `${Math.round(targetHeight)}px`;
    card.style.overflow = 'hidden';

    card.setAttribute('data-target-width', String(targetWidth));
    card.setAttribute('data-target-height', String(targetHeight));
    card.setAttribute('data-export-width', String(exportTargetW));
    card.setAttribute('data-export-height', String(exportTargetH));

    const body = card.querySelector('.md-body') as HTMLElement | null;
    if (body) {
      body.style.display = 'block';
    }

    const footer = card.querySelector('.card-footer') as HTMLElement | null;
    if (footer) {
      footer.style.marginTop = 'auto';
    }
  };

  const buildTitleBox = (): HTMLElement | null => {
    if (!cfg.showTitle || !cfg.titleText) return null;
    const titleBox = document.createElement('div');
    titleBox.className = 'card-title';
    const titleH = document.createElement('h1');
    titleH.textContent = cfg.titleText;
    titleBox.appendChild(titleH);
    return titleBox;
  };

  const appendFooter = (card: HTMLElement, page: number, total: number) => {
    if (!cfg.showWatermark || !cfg.watermarkText) return;
    const text = total > 1 ? `${page} / ${total} · ${cfg.watermarkText}` : cfg.watermarkText;
    card.appendChild(createFooter(text, cfg.watermarkPosition));
  };

  // 非浏览器环境安全降级为单卡片
  if (typeof document === 'undefined' || !document.body) {
    formatPagedCard(fullCard);
    return [fullCard];
  }

  const bodyEl = fullCard.querySelector('.md-body') as HTMLElement | null;
  if (!bodyEl || bodyEl.children.length === 0) {
    formatPagedCard(fullCard);
    return [fullCard];
  }

  // ========== Frame：离屏挂载真实原型卡，度量与渲染同一环境 ==========
  const host = document.createElement('div');
  host.style.cssText =
    `position:fixed;left:-99999px;top:0;width:${targetWidth}px;pointer-events:none;opacity:0;z-index:-1;`;
  host.appendChild(fullCard);
  document.body.appendChild(host);

  try {
    try {
      if (document.fonts?.ready) await document.fonts.ready;
    } catch {
      /* ignore */
    }

    // 帧参数全部读取真实样式，不使用散落常数
    const cardStyle = getComputedStyle(fullCard);
    const padTop = parseFloat(cardStyle.paddingTop) || 0;
    const padBottom = parseFloat(cardStyle.paddingBottom) || 0;
    let titleSlot = 0;
    const titleBoxEl = fullCard.querySelector('.card-title') as HTMLElement | null;
    if (titleBoxEl) {
      const ts = getComputedStyle(titleBoxEl);
      titleSlot =
        titleBoxEl.getBoundingClientRect().height +
        (parseFloat(ts.marginTop) || 0) +
        (parseFloat(ts.marginBottom) || 0);
    }
    // 页脚槽：探测页脚实测高度（显示与不显示水印容量一致）
    const existingFooter = fullCard.querySelector('.card-footer') as HTMLElement | null;
    let footerSlot: number;
    if (existingFooter) {
      footerSlot = existingFooter.getBoundingClientRect().height;
    } else {
      const probeFooter = createFooter(FOOTER_PROBE_TEXT, cfg.watermarkPosition);
      probeFooter.style.position = 'absolute';
      probeFooter.style.visibility = 'hidden';
      fullCard.appendChild(probeFooter);
      footerSlot = probeFooter.getBoundingClientRect().height;
      fullCard.removeChild(probeFooter);
    }
    const capacity = Math.max(120, targetHeight - padTop - padBottom - footerSlot);
    const firstCapacity = Math.max(100, capacity - titleSlot);

    // ========== Atomize：从真实渲染树提取线原子 ==========
    const ATOMIC_SEL =
      'img,pre,table,svg,canvas,hr,iframe,video,audio,object,embed,' +
      '.katex-display,.md-mermaid-block,.md-code-block,.md-img-wrap';
    const HEADING_SEL = 'h1,h2,h3,h4,h5,h6';
    // 数学公式/图形子树：不深入，其内部不产生断点，行位置由宿主行承载
    const OPAQUE_SEL = '.katex, .katex-display, svg, math, pre';

    // 列表项逻辑序号（data 属性随 cloneNode 保留，供续排页 start 校正）
    bodyEl.querySelectorAll('ol').forEach((ol) => {
      const base = parseInt(ol.getAttribute('start') || '1', 10) || 1;
      Array.from(ol.children).forEach((li, i) => {
        (li as HTMLElement).setAttribute('data-li-index', String(base + i));
      });
    });

    interface LiEntry {
      el: HTMLElement;
      started: boolean;
    }
    const liStack: LiEntry[] = [];
    const atoms: LineAtom[] = [];

    const pushAtom = (cut: LayoutCut, top: number, bottom: number, keepWithNext: boolean) => {
      if ((globalThis as any).__INKROLL_DEBUG_PAGINATION) {
        const c = cut.node;
        const snippet =
          c.nodeType === 3
            ? JSON.stringify((c.textContent || '').slice(cut.offset, cut.offset + 14))
            : `<${(c as HTMLElement).tagName}>`;
        console.log(
          `[atom] y=${top.toFixed(1)}~${bottom.toFixed(1)} keep=${keepWithNext ? 1 : 0} @${snippet}`
        );
      }
      // 断点恰好落在某 li 内容起点时，提升到 li 元素边界（最外层未开始的 li 优先），
      // 避免页尾留下只渲染 marker 的空 li，也保证内容所在页正确显示序号
      let liftTo: HTMLElement | null = null;
      for (const e of liStack) {
        if (!e.started) liftTo = e.el;
      }
      if (liftTo) {
        cut = { node: liftTo, offset: BEFORE_ELEMENT };
      }
      const continuedLiCount = liStack.filter((e) => e.started).length;
      atoms.push({ startCut: cut, top, bottom, keepWithNext, continuedLiCount });
      liStack.forEach((e) => {
        e.started = true;
      });
    };

    const isBlockLevel = (el: HTMLElement): boolean => {
      const d = getComputedStyle(el).display;
      return d !== 'inline' && d !== 'inline-block' && d !== 'contents';
    };

    /** 打开/收拢当前行盒；跨行内元素的同一视觉行合并为一个原子 */
    let openLine: { cut: LayoutCut; top: number; bottom: number; strut: number; lineBoxH: number } | null =
      null;

    // 行盒高度：优先用相邻行距（精确），末行退化为宿主块的 strut 行高
    const strutOf = (textNode: Text): number => {
      let el = textNode.parentElement;
      while (el && el !== bodyEl.parentElement) {
        const d = getComputedStyle(el).display;
        if (d !== 'inline' && d !== 'inline-block' && d !== 'contents') break;
        el = el.parentElement;
      }
      const lh = parseFloat(getComputedStyle(el || bodyEl).lineHeight);
      return isFinite(lh) ? lh : 0;
    };

    const closeLine = () => {
      if (!openLine) return;
      // 行盒坐标：字形墨迹边界 → 行盒边界（含半行距），与浏览器实际渲染高度严格一致
      const glyphH = openLine.bottom - openLine.top;
      const lineBoxH = Math.max(openLine.lineBoxH, openLine.strut, glyphH);
      const leadHalf = Math.max(0, (lineBoxH - glyphH) / 2);
      pushAtom(openLine.cut, openLine.top - leadHalf, openLine.top - leadHalf + lineBoxH, false);
      openLine = null;
    };

    const collectTextLines = (textNode: Text): void => {
      // 数学公式/代码内部的文本不参与行判定（其位置由宿主行承载）
      let p: Node | null = textNode.parentNode;
      while (p && p !== bodyEl) {
        const el = p as HTMLElement;
        if (el.matches?.(OPAQUE_SEL)) return;
        p = p.parentNode;
      }
      const len = textNode.length;
      const strut = strutOf(textNode);
      for (let i = 0; i < len; i++) {
        const r = document.createRange();
        r.setStart(textNode, i);
        r.setEnd(textNode, i + 1);
        const rect = r.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (
          openLine &&
          rect.top >= openLine.top - LINE_TOP_EPSILON &&
          rect.top <= openLine.top + LINE_TOP_EPSILON
        ) {
          // 同一视觉行的后续片段（跨行内元素，如粗体→常规文字、上/下标）：
          // 延长当前行原子，绝不在此产生断点，否则整行会被从中间切开
          if (rect.bottom > openLine.bottom) openLine.bottom = rect.bottom;
          continue;
        }
        if (openLine && rect.top > openLine.top + LINE_TOP_EPSILON) {
          openLine.lineBoxH = rect.top - openLine.top; // 相邻行距 = 精确行盒高
        }
        closeLine(); // 真正的新行（含任何异常位移的防御性收拢）
        openLine = {
          cut: { node: textNode, offset: i },
          top: rect.top,
          bottom: rect.bottom,
          strut,
          lineBoxH: strut,
        };
      }
    };

    const walkContainer = (container: HTMLElement): void => {
      Array.from(container.childNodes).forEach((node, childIndex) => {
        if (node.nodeType === 3) {
          collectTextLines(node as Text);
          return;
        }
        if (node.nodeType !== 1) return;
        const el = node as HTMLElement;

        // 数学/图形子树整体不深入：无论行内还是块级，都不产生断点
        try {
          if (el.matches?.(OPAQUE_SEL)) return;
        } catch {
          /* ignore */
        }

        const atomic = isAtomicBlockEl(el, ATOMIC_SEL);
        const heading = el.matches?.(HEADING_SEL) ?? false;

        if (isBlockLevel(el)) {
          // 块级边界必断行
          closeLine();
          if (atomic || heading) {
            const rect = el.getBoundingClientRect();
            pushAtom(
              { node: el, offset: BEFORE_ELEMENT },
              rect.top,
              rect.bottom,
              heading
            );
            return;
          }
          const isLi = el.tagName === 'LI';
          if (isLi) liStack.push({ el, started: false });
          const countBefore = atoms.length;
          walkContainer(el);
          if (isLi) liStack.pop();
          closeLine();
          // 块产出了高度但没有任何可拆原子（如仅含公式/图片的段落）→ 整块原子
          if (atoms.length === countBefore && el.getBoundingClientRect().height > 0.5) {
            const rect = el.getBoundingClientRect();
            pushAtom({ node: el, offset: BEFORE_ELEMENT }, rect.top, rect.bottom, false);
          }
          return;
        }

        // 行内元素：不结束当前行，继续深入
        walkContainer(el);
      });
    };

    walkContainer(bodyEl);
    closeLine();

    if (atoms.length === 0) {
      formatPagedCard(fullCard);
      return [fullCard];
    }

    // ========== Allocation：均衡分配 ==========
    const H = atoms[atoms.length - 1].bottom - atoms[0].top;
    if (H <= firstCapacity) {
      document.body.removeChild(host);
      formatPagedCard(fullCard);
      return [fullCard];
    }

    const N = Math.max(1, Math.ceil((H - 1e-6) / capacity));
    const target = H / N;

    const pageStarts: LineAtom[] = [];
    const pageEndCuts: (LayoutCut | null)[] = [];
    let s = 0;
    let pageIdx = 0;
    while (s < atoms.length) {
      const cap = pageIdx === 0 ? firstCapacity : capacity;
      const takeRest = pageIdx >= N - 1;
      const startTop = atoms[s].top;

      // 容量上限内最大合法页尾（keep-with-next 原子不作页尾）
      let maxE = s;
      while (maxE + 1 < atoms.length && atoms[maxE + 1].bottom - startTop <= cap + 1e-6) {
        maxE++;
      }
      while (maxE > s && atoms[maxE].keepWithNext) maxE--;

      let e = maxE;
      if (!takeRest) {
        // 在合法断点中取距均衡目标最近者
        const ideal = startTop + target;
        let bestDiff = Infinity;
        for (let t = s; t <= maxE; t++) {
          const d = Math.abs(atoms[t].bottom - ideal);
          if (d < bestDiff) {
            bestDiff = d;
            e = t;
          }
        }
        while (e > s && atoms[e].keepWithNext) e--;
      }

      pageStarts.push(atoms[s]);
      pageEndCuts.push(atoms[e + 1] ? atoms[e + 1].startCut : null);
      s = e + 1;
      pageIdx++;
      if (pageIdx > N + 8) break; // 防御性上限，正常路径不触达
    }

    const totalPages = pageEndCuts.length;

    // ========== Assemble：行盒边界渐进切片 ==========
    const pathFrom = (root: Node, node: Node): number[] => {
      const path: number[] = [];
      let n: Node = node;
      while (n !== root && n.parentNode) {
        const parent = n.parentNode;
        path.unshift(Array.prototype.indexOf.call(parent.childNodes, n));
        n = parent;
      }
      return path;
    };

    const resultCards: HTMLElement[] = [];
    // 文本切点的偏移平移表：head 裁切把文本节点截去左半后，原始偏移需平移才能继续使用
    const cutOffsetAdjust = new Map<Node, number>();
    const resolveTextOffset = (node: Node, original: number): number =>
      original - (cutOffsetAdjust.get(node) || 0);

    for (let p = 0; p < totalPages; p++) {
      const startAtom = pageStarts[p];
      // 活树只切头：移除本页之前的内容，剩余树 = 本页及之后所有页
      const head = document.createRange();
      head.setStart(bodyEl, 0);
      const sc = startAtom.startCut;
      if (sc.offset === BEFORE_ELEMENT) {
        const r = resolveElementCut(sc.node);
        if (!r) continue;
        head.setEnd(r.container, r.offset);
      } else {
        head.setEnd(sc.node, resolveTextOffset(sc.node, sc.offset));
      }
      head.deleteContents();
      if (sc.offset !== BEFORE_ELEMENT && sc.node.nodeType === 3) {
        cutOffsetAdjust.set(sc.node, sc.offset);
      }

      // 此刻 bodyEl 内容 = 本页及之后；克隆后再在克隆上切尾，得到恰好本页
      const pageBody = bodyEl.cloneNode(true) as HTMLElement;

      // 页断点处前后的纵向 margin 无意义，且在弹性格式化上下文中不会折叠出体；
      // 沿首/尾元素链清零，保证页面内容高度与原子度量严格一致
      let fe = pageBody.firstElementChild as HTMLElement | null;
      while (fe) {
        fe.style.marginTop = '0';
        fe = fe.firstElementChild as HTMLElement | null;
      }
      let le = pageBody.lastElementChild as HTMLElement | null;
      while (le) {
        le.style.marginBottom = '0';
        le = le.lastElementChild as HTMLElement | null;
      }

      const endCut = pageEndCuts[p];
      if (endCut) {
        const endPath = pathFrom(bodyEl, endCut.node);
        let en: Node = pageBody;
        for (const idx of endPath) en = en.childNodes[idx];
        const tail = document.createRange();
        if (endCut.offset === BEFORE_ELEMENT) {
          const r = resolveElementCut(en);
          if (!r) continue;
          tail.setStart(r.container, r.offset);
        } else {
          // 克隆树与活树同步截断，平移量一致，直接套用活树的平移表
          tail.setStart(en, resolveTextOffset(endCut.node, endCut.offset));
        }
        tail.setEnd(pageBody, pageBody.childNodes.length);
        tail.deleteContents();
      }

      // 续排标注：隐藏跨页 li 的 marker；ol 以首项逻辑序号 start 续排
      const startPath = pathFrom(bodyEl, startAtom.startCut.node);
      let cn: Node = pageBody;
      for (const idx of startPath) cn = cn.childNodes[idx];
      const cutParent = cn.nodeType === 3 ? cn.parentNode! : cn;
      const liChain: HTMLElement[] = [];
      let up: Node | null = cutParent;
      while (up && up !== pageBody) {
        if (up.nodeType === 1 && (up as HTMLElement).tagName === 'LI') {
          liChain.push(up as HTMLElement);
        }
        up = up.parentNode;
      }
      const suppress = Math.min(startAtom.continuedLiCount, liChain.length);
      for (let k = 0; k < suppress; k++) {
        liChain[k].style.listStyle = 'none';
      }
      pageBody.querySelectorAll('ol').forEach((ol) => {
        const firstLi = ol.firstElementChild as HTMLElement | null;
        const idx = firstLi?.getAttribute('data-li-index');
        if (idx) ol.setAttribute('start', idx);
      });

      const card = createCardFrame({ ...cfg, cardWidth: targetWidth }, theme, vars);
      if (p === 0) {
        const tb = buildTitleBox();
        if (tb) card.appendChild(tb);
      }
      card.appendChild(pageBody);
      appendFooter(card, p + 1, totalPages);
      formatPagedCard(card);
      resultCards.push(card);
    }

    // ========== 校验（断言而非兜底）：逐页实测正文高度，超出即暴露引擎缺陷 ==========
    const pageCaps = resultCards.map((_, i) => (i === 0 ? firstCapacity : capacity));
    for (let i = 0; i < resultCards.length; i++) {
      const card = resultCards[i];
      host.appendChild(card);
      const b = card.querySelector('.md-body') as HTMLElement | null;
      if (b) {
        const h = b.getBoundingClientRect().height;
        if (h > pageCaps[i] + 0.5) {
          console.warn(
            `[inkroll] page ${i + 1}/${resultCards.length} overflow: body ${h.toFixed(1)}px > capacity ${pageCaps[i].toFixed(1)}px`
          );
        }
      }
      host.removeChild(card);
    }

    return resultCards;
  } finally {
    if (fullCard.parentNode === host) host.removeChild(fullCard);
    if (host.parentNode === document.body) document.body.removeChild(host);
  }
}
