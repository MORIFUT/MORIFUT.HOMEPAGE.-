/**
 * MORIFUT 予約確認メール送信（Google Apps Script）
 *
 * 使い方は SETUP.md の「5. 予約メール通知」を参照してください。
 * このスクリプトは予約番号だけを受け取り、Firebaseに保存された予約内容を
 * 自分で読み直してからメールを送ります（なりすましメール送信の防止）。
 */

// ===== 設定（必要なら変更） =====
const DB_URL     = 'https://morifut-b033c-default-rtdb.asia-southeast1.firebasedatabase.app';
const SITE_URL   = 'https://morifut.github.io/MORIFUT.HOMEPAGE.-/';
const ADMIN_MAIL = 'morifut20252026@gmail.com';   // 予約が入ったら運営にも通知
const INSTAGRAM_URL = 'https://www.instagram.com/mori_fut/';
const SENDER     = 'MORIFUT';

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const id = parseResvNo_(body.resvNo);
    if (!id) return json_({ ok: false, error: 'bad_resv' });

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (body.type === 'cancel') return json_(handleCancel_(id));
      return json_(handleBooking_(id));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err) });
  }
}

function doGet() {
  return ContentService.createTextOutput('MORIFUT mail endpoint is running.');
}

// ---- 予約完了メール ----
function handleBooking_(id) {
  const props = PropertiesService.getScriptProperties();
  const key = 'sent_' + id.no;
  if (props.getProperty(key)) return { ok: true, skipped: 'already_sent' };
  const adminKey = 'sent_admin_' + id.no;
  const participantKey = 'sent_participant_' + id.no;

  const b = fetchBooking_(id);
  if (!b) return { ok: false, error: 'not_found' };

  // 30分以上前の予約には送らない（古い予約番号を使った再送防止）
  if (b.createdAt && Date.now() - b.createdAt > 30 * 60 * 1000) return { ok: false, error: 'too_old' };

  const people = toList_(b.people);
  const venueUrl = venueUrlForBooking_(b);
  let email = validEmail_(b.email || '');
  let emailStatus = email ? 'legacy_booking_field' : 'not_provided';
  if (!email && b.emailOnFile) {
    try {
      const contact = fetchPrivateContact_(id);
      email = validEmail_(contact.email || '');
      emailStatus = contact.status;
    } catch (err) {
      console.error('privateContacts read failed: ' + err);
      emailStatus = 'read_error';
    }
  }
  const lines = [];
  lines.push((people[0] && people[0].name ? people[0].name : '') + ' 様');
  lines.push('');
  lines.push('MORIFUTへのご予約ありがとうございます。');
  lines.push('以下の内容でご予約を承りました。');
  lines.push('');
  lines.push('━━━━━━━━━━━━━━━━');
  lines.push('予約番号：' + id.no);
  lines.push('イベント：' + b.evName);
  lines.push('日時　　：' + fmtDate_(b.evDate) + ' ' + (b.evTime || ''));
  lines.push('会場　　：' + (b.venue || ''));
  if (venueUrl) {
    lines.push((b.schoolMode ? '小学校のGoogleマップ：' : '会場マップ：') + venueUrl);
  }
  lines.push('参加人数：' + b.cnt + '名');
  people.forEach(function (p, i) {
    lines.push('　' + (i + 1) + '. ' + p.name + '（' + p.status + ' / RANK' + p.rank + '）');
  });
  if (b.disc) lines.push('割引　　：-' + yen_(b.disc));
  lines.push('合計金額：' + yen_(b.total) + '（当日お支払い）');
  if (b.note) lines.push('備考　　：' + b.note);
  lines.push('━━━━━━━━━━━━━━━━');
  lines.push('');
  lines.push('▼ 予約の確認・取り消し');
  lines.push(SITE_URL + '?r=' + encodeURIComponent(id.no));
  lines.push('');
  lines.push('【キャンセルについて】');
  lines.push('前日までは上のページから取り消しできます。');
  lines.push('当日のキャンセルはキャンセル料100%（参加費全額）を頂戴いたします。');
  lines.push('');
  lines.push('ご不明な点はInstagramのDMまたはこのメールへの返信でお問い合わせください。');
  lines.push(INSTAGRAM_URL);
  lines.push('');
  lines.push('当日お会いできることを楽しみにしています！');
  lines.push('当日の受付用QRコードは、このメール本文の画像または添付PNGをご利用ください。');
  lines.push('MORIFUT');

  let participantStatus = email ? '送信できず' : (emailStatus === 'not_provided' ? '希望なし' : '送信先を取得できず（' + emailStatus + '）');
  if (props.getProperty(participantKey)) {
    participantStatus = email ? '送信済み（' + email + '）' : participantStatus;
  } else if (email) {
    try {
      const qrBlob = createReservationQrBlob_(id.no);
      const safeResvNo = escapeHtml_(id.no);
      const qrHtml = [
        '<div style="font-family:Arial,sans-serif;color:#0b2442;max-width:560px;margin:0 auto;line-height:1.6">',
        '<h2 style="font-size:20px;margin:0 0 12px">MORIFUT ご予約完了</h2>',
        '<p>ご予約ありがとうございます。予約確認メールをお送りします。</p>',
        '<p><b>予約番号：</b>' + safeResvNo + '</p>',
        '<p><b>イベント：</b>' + escapeHtml_(b.evName) + '</p>',
        '<p><b>日時：</b>' + escapeHtml_(fmtDate_(b.evDate) + ' ' + (b.evTime || '')) + '</p>',
        '<p><b>会場：</b>' + escapeHtml_(b.venue || '') + '</p>',
        venueUrl ? '<p><b>' + (b.schoolMode ? '小学校の場所：' : '会場URL：') + '</b><a href="' + escapeHtml_(venueUrl) + '" target="_blank" rel="noopener">Googleマップで' + (b.schoolMode ? '小学校' : '会場') + 'を確認</a></p>' : '',
        '<p><b>参加人数：</b>' + escapeHtml_(b.cnt) + '名</p>',
        '<p><b>参加者：</b>' + people.map(function (p) { return escapeHtml_(p.name); }).join('、') + '</p>',
        '<p><b>合計金額：</b>' + escapeHtml_(yen_(b.total)) + '（当日お支払い）</p>',
        '<p>当日は下のQRコードをスタッフにご提示ください。読み取れない場合は、予約番号をお伝えください。</p>',
        '<div style="text-align:center;margin:20px 0"><img src="cid:bookingQr" width="320" height="320" alt="当日受付用QRコード" style="display:inline-block;width:320px;height:320px;max-width:100%"></div>',
        '<p>QRコード画像はPNGファイルとしても添付しています。</p>',
        '<p>予約内容の確認・取り消し：<a href="' + escapeHtml_(SITE_URL + '?r=' + encodeURIComponent(id.no)) + '">予約確認ページ</a></p>',
        '<p>当日お会いできることを楽しみにしています。<br>MORIFUT</p>',
        '</div>'
      ].join('');
      MailApp.sendEmail({
        to: email,
        name: SENDER,
        replyTo: ADMIN_MAIL,
        subject: '【MORIFUT】ご予約を承りました（' + fmtDate_(b.evDate) + ' ' + b.evName + '）',
        body: lines.join('\n'),
        htmlBody: qrHtml,
        inlineImages: { bookingQr: qrBlob },
        attachments: [qrBlob.copyBlob().setName('MORIFUT_' + id.no + '_QR.png')]
      });
      props.setProperty(participantKey, JSON.stringify({ t: Date.now(), qr: true }));
      participantStatus = '送信済み（QR画像・会場URL付き：' + email + ')';
    } catch (err) {
      console.error('participant confirmation email failed: ' + err);
      participantStatus = '送信失敗（' + email + '）';
    }
  } else {
    // No address is an intentional opt-out; failed private-contact lookups remain retryable.
    if (emailStatus === 'not_provided') props.setProperty(participantKey, JSON.stringify({ t: Date.now() }));
  }

  // 運営への通知
  const admin = [
    '予約が入りました。', '',
    '予約番号：' + id.no,
    'イベント：' + b.evName + '（' + fmtDate_(b.evDate) + ' ' + (b.evTime || '') + '）',
    venueUrl ? (b.schoolMode ? '小学校のGoogleマップ：' : '会場URL：') + venueUrl : '',
    '人数　　：' + b.cnt + '名 / ' + yen_(b.total),
    '参加者　：' + people.map(function (p) { return p.name; }).join('、'),
    '参加者への確認メール：' + participantStatus,
    'Instagram：' + (b.igId ? '@' + b.igId : '-'),
    '備考　　：' + (b.note || '-'), '',
    '管理画面：' + SITE_URL + 'admin.html'
  ];
  if (!props.getProperty(adminKey)) {
    try {
      MailApp.sendEmail({ to: ADMIN_MAIL, name: SENDER, subject: '【MORIFUT】予約が入りました：' + fmtDate_(b.evDate) + ' ' + b.evName + '（' + b.cnt + '名）', body: admin.join('\n') });
      props.setProperty(adminKey, JSON.stringify({ t: Date.now() }));
    } catch (err) {
      console.error('admin booking notification failed: ' + err);
      return { ok: false, error: 'admin_email_failed', participantEmail: participantStatus };
    }
  }

  if (props.getProperty(participantKey) && props.getProperty(adminKey)) {
    props.setProperty(key, JSON.stringify({ t: Date.now(), email: email || '', evName: b.evName, evDate: b.evDate, evTime: b.evTime || '', cnt: b.cnt }));
  }

  // 取り消しメール用に最小限の情報だけ保存（60日で自動削除）
  return { ok: true, participantEmail: participantStatus, adminNotified: true };
}

// ---- 取り消しメール（予約が本当に消えている場合のみ送信） ----
function handleCancel_(id) {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('sent_' + id.no);
  if (!raw) return { ok: false, error: 'unknown' };
  if (fetchBooking_(id)) return { ok: false, error: 'still_exists' };
  const info = JSON.parse(raw);
  props.deleteProperty('sent_' + id.no);

  if (info.email) {
    MailApp.sendEmail({
      to: info.email, name: SENDER, replyTo: ADMIN_MAIL,
      subject: '【MORIFUT】ご予約の取り消しを承りました',
      body: [
        'MORIFUTをご利用いただきありがとうございます。',
        '以下のご予約の取り消しが完了しました。', '',
        '予約番号：' + id.no,
        'イベント：' + info.evName,
        '日時　　：' + fmtDate_(info.evDate) + ' ' + info.evTime, '',
        'またのご参加をお待ちしております。',
        'お問い合わせ：InstagramのDMまたはこのメールへの返信',
        INSTAGRAM_URL,
        'MORIFUT'
      ].join('\n')
    });
  }
  MailApp.sendEmail({ to: ADMIN_MAIL, name: SENDER, subject: '【取消通知】' + fmtDate_(info.evDate) + ' ' + info.evName, body: '予約番号 ' + id.no + '（' + info.cnt + '名）が参加者により取り消されました。' });
  return { ok: true };
}

// 予約番号自体をQR化する。予約・受付画面で共通利用している値をそのままエンコード。
// QR生成サービスに渡すのは個人情報を含まない予約番号のみ。
function createReservationQrBlob_(resvNo) {
  const url = 'https://quickchart.io/qr?text=' + encodeURIComponent(String(resvNo)) + '&size=360&margin=2&ecLevel=M&format=png';
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200 || String(response.getBlob().getContentType()).indexOf('image/png') !== 0) {
    throw new Error('reservation QR image generation failed');
  }
  return response.getBlob().setName('MORIFUT_' + String(resvNo) + '_QR.png');
}
function escapeHtml_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

// 古い送信記録の掃除（トリガーで1日1回実行すると安心。設定しなくても動作します）
function cleanup() {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties(), limit = Date.now() - 60 * 24 * 3600 * 1000;
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sent_') !== 0) return;
    try { if (JSON.parse(all[k]).t < limit) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}

// 初回の権限許可・動作テスト用（エディタで選んで実行）
function testMail() {
  MailApp.sendEmail(ADMIN_MAIL, '【MORIFUT】メール送信テスト', 'このメールが届いていれば、送信の設定は完了です。');
}

// ===== 内部関数 =====
function fetchBooking_(id) {
  const res = UrlFetchApp.fetch(DB_URL + '/bookings/' + encodeURIComponent(id.pub) + '/' + encodeURIComponent(id.sec) + '.json', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  return JSON.parse(res.getContentText());
}
function venueUrlForBooking_(booking) {
  let url = validHttpsUrl_(booking && booking.mapUrl);
  if (!url && booking && booking.evId) {
    try {
      const res = UrlFetchApp.fetch(DB_URL + '/events/' + encodeURIComponent(booking.evId) + '.json', { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        const event = JSON.parse(res.getContentText() || 'null');
        url = validHttpsUrl_(event && event.mapUrl);
      }
    } catch (err) {
      console.error('event map URL lookup failed: ' + err);
    }
  }
  if (url) return url;
  const venue = String(booking && booking.schoolMode && booking.schoolMapQuery || booking && booking.venue || '').trim();
  return venue ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(venue) : '';
}
function validHttpsUrl_(value) {
  const url = String(value || '').trim();
  return /^https:\/\/[^\s<>"']+$/i.test(url) ? url : '';
}
// Email is stored at privateContacts/{pub}/{secret}; use the Apps Script owner OAuth token
// so the address never has to be copied into public booking data or trusted from the browser.
function fetchPrivateContact_(id) {
  try {
    const url = DB_URL + '/privateContacts/' + encodeURIComponent(id.pub) + '/' + encodeURIComponent(id.sec) + '.json';
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return { email: '', status: 'http_' + res.getResponseCode() };
    const data = JSON.parse(res.getContentText() || 'null');
    return { email: data && data.email ? String(data.email) : '', status: data ? 'ok' : 'not_found' };
  } catch (err) {
    console.error('privateContacts read failed: ' + err);
    return { email: '', status: 'read_error' };
  }
}
function validEmail_(value) {
  const email = String(value || '').trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}
function parseResvNo_(input) {
  let s = String(input || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (s.indexOf('MF') === 0) s = s.slice(2);
  let pubLength;
  if (s.length === 14) pubLength = 6;       // current: 6-char public ID + 8-char secret
  else if (s.length === 12) pubLength = 4;  // legacy: 4-char public ID + 8-char secret
  else return null;
  const pub = s.slice(0, pubLength), sec = s.slice(pubLength);
  return { pub: pub, sec: sec, no: 'MF-' + pub + '-' + sec };
}
function toList_(o) { return Array.isArray(o) ? o.filter(Boolean) : Object.keys(o || {}).map(function (k) { return o[k]; }); }
function fmtDate_(s) {
  if (!s) return '';
  const d = new Date(s + 'T00:00:00+09:00'), w = ['日', '月', '火', '水', '木', '金', '土'];
  const jst = new Date(d.getTime() + 9 * 3600 * 1000);
  return (jst.getUTCMonth() + 1) + '/' + jst.getUTCDate() + '（' + w[jst.getUTCDay()] + '）';
}
function yen_(n) { return '¥' + Number(n || 0).toLocaleString('ja-JP'); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
