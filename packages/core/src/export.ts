import { buildCard, buildCardPages, processMermaid } from './render';
import { CORE_EMBEDDED_CSS } from './styles/embedded-css';
import { normalizeConfig } from './themes';
import type { CoreExtensions, InkrollOptions } from './types';

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

export async function exportElement(
  element: HTMLElement,
  scale = 3,
  format: 'png' | 'jpeg' = 'png'
): Promise<string> {
  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 50));

  // 克隆卡片 DOM（保留所有内联主题变量与尺寸设置）
  const clone = element.cloneNode(true) as HTMLElement;

  // 兜底：隐藏非展开态的 <details> 子内容，防止部分浏览器在 foreignObject 内误展示
  const closedDetails = clone.querySelectorAll('details');
  for (let di = 0; di < closedDetails.length; di++) {
    if (closedDetails[di].hasAttribute('open')) continue;
    const kids = closedDetails[di].children;
    for (let dc = 0; dc < kids.length; dc++) {
      const tag = kids[dc].tagName ? kids[dc].tagName.toLowerCase() : '';
      if (tag !== 'summary') {
        (kids[dc] as HTMLElement).style.display = 'none';
      }
    }
  }

  // 纯净核心样式表：直接使用内置排版与 KaTeX base64 字体，完全阻断宿主网站全局 CSS 污染
  let cssText = CORE_EMBEDDED_CSS || '';

  // 若页面注入了特定自定义 inkroll 样式表，安全补充（不遍历全量第三方宿主样式表）
  const customStyleEl = document.getElementById('inkroll-custom-style');
  if (customStyleEl && customStyleEl.textContent) {
    cssText += '\n' + customStyleEl.textContent;
  }

  // XML 特殊字符转义（防止样式内 &skey 等导致 XMLSerializer 失败）
  cssText = cssText.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  // 外部图片转 dataURL 避免跨域 taint canvas
  const imgs = clone.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i++) {
    const src = imgs[i].getAttribute('src') || '';
    if (/^(data:|blob:)/.test(src)) continue;
    try {
      const res = await fetch(src, { referrerPolicy: 'no-referrer' });
      if (res.ok) {
        const dataUrl = await blobToDataURL(await res.blob());
        imgs[i].setAttribute('src', dataUrl);
      }
    } catch {
      // 无法获取则保留原地址
    }
  }

  const wrap = document.createElement('div');
  wrap.style.cssText = 'width: 100%; height: 100%; margin: 0; padding: 0;';
  wrap.appendChild(clone);
  clone.style.setProperty('margin', '0', 'important');
  clone.style.setProperty('width', '100%', 'important');
  clone.style.setProperty('height', '100%', 'important');
  clone.style.setProperty('min-height', '100%', 'important');
  clone.style.setProperty('box-sizing', 'border-box', 'important');

  const xml = new XMLSerializer().serializeToString(wrap);

  const targetW =
    parseFloat(element.getAttribute('data-target-width') || '') || element.offsetWidth || 500;

  const cardRect = element.getBoundingClientRect();
  let naturalH = Math.max(
    element.scrollHeight || 0,
    element.offsetHeight || 0,
    Math.ceil(cardRect.height || 0)
  );
  const footerEl = element.querySelector('.card-footer') as HTMLElement | null;
  if (footerEl) {
    const footerRect = footerEl.getBoundingClientRect();
    const iframeWin = element.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const computed = iframeWin && iframeWin.getComputedStyle ? iframeWin.getComputedStyle(element) : null;
    const padB = computed ? (parseFloat(computed.paddingBottom || '0') || 0) : 0;
    const footerBottomRel = Math.ceil((footerRect.bottom - cardRect.top) + padB);
    naturalH = Math.max(naturalH, footerBottomRel);
  }

  const targetH =
    parseFloat(element.getAttribute('data-target-height') || '') || naturalH || 300;
  const exportW = parseFloat(element.getAttribute('data-export-width') || '');
  const exportH = parseFloat(element.getAttribute('data-export-height') || '');

  const width = targetW;
  const height = targetH;

  const MAX_CANVAS_DIM = 16384;
  let safeScale = scale;
  if (height * safeScale > MAX_CANVAS_DIM) {
    safeScale = Math.max(0.5, Math.floor((MAX_CANVAS_DIM / height) * 100) / 100);
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"` +
    ` width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style>${cssText}</style>` +
    `<foreignObject width="100%" height="100%" x="0" y="0">${xml}</foreignObject></svg>`;

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const image = new Image();

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('SVG 光栅化失败'));
    image.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(scale === 3 && exportW ? exportW : width * safeScale);
  canvas.height = Math.round(scale === 3 && exportH ? exportH : height * safeScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 Canvas 上下文');

  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  return format === 'jpeg'
    ? canvas.toDataURL('image/jpeg', 0.95)
    : canvas.toDataURL('image/png');
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.download = filename;
  a.href = dataUrl;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

let offscreenIframe: HTMLIFrameElement | null = null;
function getOffscreenHost(): HTMLElement {
  if (typeof document !== 'undefined') {
    const contaminatedStyle = document.getElementById('inkroll-runtime-css');
    if (contaminatedStyle && contaminatedStyle.parentNode) {
      contaminatedStyle.parentNode.removeChild(contaminatedStyle);
    }
  }

  if (!offscreenIframe || !offscreenIframe.contentDocument || !offscreenIframe.contentDocument.body) {
    if (offscreenIframe && offscreenIframe.parentNode) {
      offscreenIframe.parentNode.removeChild(offscreenIframe);
    }
    offscreenIframe = document.createElement('iframe');
    offscreenIframe.setAttribute('data-inkroll-iframe', '');
    offscreenIframe.style.cssText =
      'position:fixed;left:-99999px;top:0;width:1200px;height:0;visibility:hidden;border:0;pointer-events:none;opacity:0;z-index:-1;';
    document.body.appendChild(offscreenIframe);

    const doc = offscreenIframe.contentDocument || offscreenIframe.contentWindow!.document;
    doc.open();
    doc.write(
      '<!DOCTYPE html><html><head><style>' +
      (CORE_EMBEDDED_CSS || '') +
      '</style></head><body style="margin:0;padding:0;background:transparent;"></body></html>'
    );
    doc.close();
  }
  return offscreenIframe.contentDocument!.body;
}

export async function renderToImage(
  markdown: string,
  options?: InkrollOptions,
  extensions?: CoreExtensions
): Promise<string> {
  const cfg = normalizeConfig(options);
  const card = buildCard(markdown, options, extensions);
  const host = getOffscreenHost();
  host.appendChild(card);

  try {
    if (extensions?.mermaidRenderer) {
      await processMermaid(card, extensions);
    }
    await new Promise((r) => setTimeout(r, 120));
    try {
      if (document.fonts?.ready) await document.fonts.ready;
    } catch {
      /* ignore */
    }
    await new Promise((r) => setTimeout(r, 50));

    return await exportElement(card, cfg.exportScale, cfg.exportFormat);
  } finally {
    host.removeChild(card);
  }
}

export async function renderToMultiImages(
  markdown: string,
  options?: InkrollOptions,
  extensions?: CoreExtensions
): Promise<string[]> {
  const cfg = normalizeConfig(options);
  const pages = await buildCardPages(markdown, options, extensions);
  const host = getOffscreenHost();
  const results: string[] = [];

  for (const page of pages) {
    host.appendChild(page);
    try {
      await new Promise((r) => setTimeout(r, 60));
      try {
        if (document.fonts?.ready) await document.fonts.ready;
      } catch {
        /* ignore */
      }
      results.push(await exportElement(page, cfg.exportScale, cfg.exportFormat));
    } finally {
      host.removeChild(page);
    }
  }

  return results;
}

export async function downloadCardImage(
  markdown: string,
  options?: InkrollOptions,
  extensions?: CoreExtensions
): Promise<void> {
  const cfg = normalizeConfig(options);
  const dataUrl = await renderToImage(markdown, options, extensions);

  const now = new Date();
  const stamp =
    `${now.getFullYear()}` +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') +
    '-' +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0') +
    String(now.getSeconds()).padStart(2, '0');

  const baseName = options?.fileName ? `${options.fileName}-` : 'inkroll-';
  const name = `${baseName}${stamp}.${cfg.exportFormat === 'jpeg' ? 'jpg' : 'png'}`;

  downloadDataUrl(dataUrl, name);
}
