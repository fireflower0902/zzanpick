// 핫딜·적립·글 한 줄
import { esc, safeUrl, won, ago } from './core.js';
import { ic, DEALCAT, rewardKind } from './ui-icons.js';
export const BOARD = { free: '자유', proof: '수익·당첨 인증', share: '나눔', tip: '꿀팁', qna: '질문', routine: '앱테크 루틴' };
export const dealRow = d => `
  <a class="row" href="${safeUrl(d.link)}" target="_blank" rel="noopener">${ic(d.kind === 'deal' ? DEALCAT[d.category] || 'bag' : rewardKind(d.title), 42)}
    <div class="main">
      <div class="t">${d.is_free ? '<span class="badge coin">무료</span> ' : ''}${esc(d.title)}</div>
      <div class="m">${d.store ? `<span class="badge">${esc(d.store)}</span>` : ''}
        ${d.category && d.kind === 'deal' ? `<span>${esc(d.category)}</span>·` : ''}<span>${ago(d.posted_at)}</span>
        ${d.views ? `· <span class="num">조회 ${d.views.toLocaleString()}</span>` : ''}</div>
    </div>
    ${d.kind === 'deal' && (d.price != null || d.price_text) ? `<div class="price num">${d.price != null ? won(d.price) : esc(d.price_text)}<small>${esc(d.shipping || '')}</small></div>` : ''}
  </a>`;

export const postRow = p => `
  <a class="row" href="#/post/${p.id}">
    <div class="main">
      <div class="t">${p.board === 'share' ? `<span class="badge ${p.share_status === 'open' ? 'coin' : ''}">${p.share_status === 'open' ? (p.share_mode === 'first' ? '선착순 나눔' : '추첨 나눔') : '나눔완료'}</span> ` : ''}${esc(p.title)}</div>
      <div class="m"><span class="badge">${BOARD[p.board]}</span><span>${esc(p.nickname)}</span>·<span>${ago(p.created_at)}</span>
        <span class="num">· 좋아요 ${p.likes} · 댓글 ${p.comment_count}</span>${p.apply_count ? `<span class="num">· 신청 ${p.apply_count}</span>` : ''}</div>
    </div>
  </a>`;

