// The Bolo admin app: ONE page (HTML + CSS + JS in a single string, no libraries, no web fonts, no images from the web).
// admin.js serves it at GET /api/admin. It talks to /api/admin/* with the key in the X-Admin-Key header.
// Rules for this file: no innerHTML anywhere (all text goes through textContent / createTextNode), and no backtick or dollar-brace
// inside the string below (it is a String.raw template).
export const PAGE = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>Bolo Admin</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%233468F5'/%3E%3Ccircle cx='22' cy='22' r='3.2' fill='%23F5A524'/%3E%3Cpath d='M9 8v14M9 17a5 5 0 1 1 0 .1' stroke='white' stroke-width='3' fill='none' stroke-linecap='round'/%3E%3C/svg%3E">
<style>
:root{color-scheme:light;--bg1:#DCE9FF;--bg2:#EEF4FF;--bg3:#F7FAFF;--card:#fff;--ink:#0E1A3C;--mut:#4A5A82;--line:rgba(30,60,140,.13);--acc:#3468F5;--acc-ink:#2457E6;--acc-soft:#E6EEFF;--c2:#0E9F6E;
--ok:#066B47;--ok-bg:#DDF5EA;--warn:#8A4B00;--warn-bg:#FFEFD2;--bad:#B3203F;--bad-bg:#FDE6EA;--field:#F3F6FF;--shadow:0 10px 30px rgba(40,80,170,.10);--scrim:rgba(14,26,60,.45)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg1:#0F1D44;--bg2:#091024;--bg3:#070C1C;--card:#121D3A;--ink:#ECF2FF;--mut:#A5B4D8;--line:rgba(255,255,255,.11);--acc-ink:#8FB0FF;--acc-soft:rgba(110,152,255,.17);--c2:#34E0A1;
--ok:#4BE3AB;--ok-bg:rgba(52,224,161,.14);--warn:#FFC26B;--warn-bg:rgba(255,184,77,.14);--bad:#FF8795;--bad-bg:rgba(255,107,122,.16);--field:#0D1630;--shadow:0 10px 30px rgba(0,0,0,.35);--scrim:rgba(2,6,18,.62)}}
:root[data-theme=dark]{color-scheme:dark;--bg1:#0F1D44;--bg2:#091024;--bg3:#070C1C;--card:#121D3A;--ink:#ECF2FF;--mut:#A5B4D8;--line:rgba(255,255,255,.11);--acc-ink:#8FB0FF;--acc-soft:rgba(110,152,255,.17);--c2:#34E0A1;
--ok:#4BE3AB;--ok-bg:rgba(52,224,161,.14);--warn:#FFC26B;--warn-bg:rgba(255,184,77,.14);--bad:#FF8795;--bad-bg:rgba(255,107,122,.16);--field:#0D1630;--shadow:0 10px 30px rgba(0,0,0,.35);--scrim:rgba(2,6,18,.62)}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;color:var(--ink);background:var(--bg3);background-image:linear-gradient(180deg,var(--bg1) 0%,var(--bg2) 38%,var(--bg3) 100%);background-attachment:fixed;
font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
h1,h2,h3,p{margin:0}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
a{color:var(--acc-ink)}
:focus-visible{outline:3px solid var(--acc);outline-offset:2px;border-radius:10px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.num{font-variant-numeric:tabular-nums}
.mut{color:var(--mut)}
svg{display:block}
/* brand */
.brand{font-weight:800;font-size:26px;letter-spacing:-.03em;line-height:1;color:var(--ink);text-decoration:none;display:inline-flex;align-items:baseline;gap:0}
.brand b{color:#F0A020;font-weight:800}
.brand small{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--acc-ink);background:var(--acc-soft);padding:3px 9px;border-radius:99px;margin-left:10px;transform:translateY(-3px)}
/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:14px;border:1px solid var(--line);background:var(--card);font-weight:650;transition:background .16s,transform .16s,box-shadow .16s,border-color .16s}
.btn:hover:not(:disabled){border-color:var(--acc);box-shadow:0 4px 14px rgba(52,104,245,.16)}
.btn:active:not(:disabled){transform:translateY(1px)}
.btn:disabled{opacity:.55;cursor:default}
.btn.pri{background:var(--acc);border-color:var(--acc);color:#fff}
.btn.pri:hover:not(:disabled){background:#2a5be0}
.btn.bad{background:var(--bad-bg);color:var(--bad);border-color:transparent}
.btn.ok{background:var(--ok-bg);color:var(--ok);border-color:transparent}
.btn.sm{min-height:40px;padding:0 14px;font-size:14px}
.btn.icon{width:44px;padding:0}
.btn.busy{position:relative;color:transparent!important}
.btn.busy::after{content:"";position:absolute;width:18px;height:18px;border-radius:50%;border:2.5px solid #fff;border-right-color:transparent;animation:spin .7s linear infinite}
.btn:not(.pri).busy::after{border-color:var(--acc);border-right-color:transparent}
@keyframes spin{to{transform:rotate(360deg)}}
.spin svg{animation:spin .8s linear infinite}
/* fields */
.field{width:100%;min-height:46px;border:1px solid var(--line);background:var(--field);border-radius:14px;padding:0 14px;transition:border-color .16s,box-shadow .16s}
.field:focus{outline:none;border-color:var(--acc);box-shadow:0 0 0 3px rgba(52,104,245,.25)}
textarea.field{padding:10px 14px;min-height:76px;resize:vertical}
label.lbl{display:block;font-weight:650;font-size:14px;margin-bottom:6px}
.search{position:relative;flex:1 1 220px;max-width:360px}
.search svg{position:absolute;left:13px;top:13px;color:var(--mut);pointer-events:none}
.search .field{padding-left:40px}
/* gate */
#gate{min-height:100vh;display:grid;place-items:center;padding:24px 16px}
.gcard{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);padding:32px 28px;animation:rise .25s ease-out}
.gcard h1{font-size:24px;letter-spacing:-.02em;margin:22px 0 4px}
.gcard form{margin-top:18px;display:grid;gap:14px}
.pw{position:relative}
.pw .field{padding-right:52px}
.pw button{position:absolute;right:4px;top:3px;width:40px;height:40px;border:0;background:none;border-radius:10px;color:var(--mut);display:grid;place-items:center}
.chk{display:flex;gap:10px;align-items:center;min-height:40px;cursor:pointer}
.chk input{width:20px;height:20px;accent-color:var(--acc)}
.gerr{color:var(--bad);background:var(--bad-bg);border-radius:12px;padding:10px 14px;font-weight:600}
.shake{animation:shake .38s}
@keyframes shake{20%,60%{transform:translateX(-7px)}40%,80%{transform:translateX(7px)}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
.gnote{font-size:13px;color:var(--mut);text-align:center}
.gicon{width:56px;height:56px;border-radius:18px;display:grid;place-items:center;background:var(--warn-bg);color:var(--warn);margin:22px 0 6px}
/* shell */
.shell{display:grid;grid-template-columns:252px minmax(0,1fr);min-height:100vh}
.side{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;padding:22px 14px 18px;gap:6px;border-right:1px solid var(--line);background:var(--card);background:color-mix(in srgb,var(--card) 70%,transparent)}
.side .brand{padding:2px 10px 18px}
.nav{display:flex;flex-direction:column;gap:4px}
.nav a{display:flex;align-items:center;gap:12px;min-height:44px;padding:0 12px;border-radius:14px;color:var(--mut);text-decoration:none;font-weight:650;transition:background .16s,color .16s}
.nav a:hover{background:var(--acc-soft);color:var(--ink)}
.nav a[aria-current=page]{background:var(--acc-soft);color:var(--acc-ink)}
.badge-n{margin-left:auto;min-width:22px;height:22px;padding:0 7px;border-radius:99px;background:var(--bad);color:#fff;font-size:12px;font-weight:700;display:grid;place-items:center}
:root[data-theme=dark] .badge-n{color:#2a0610}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .badge-n{color:#2a0610}}
.foot{margin-top:auto;display:grid;gap:12px}
.tsw{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:var(--field);border:1px solid var(--line);border-radius:14px;padding:4px}
.tsw button{min-height:36px;border:0;border-radius:10px;background:none;color:var(--mut);font-size:13px;font-weight:650;display:flex;align-items:center;justify-content:center;gap:5px}
.tsw button[aria-pressed=true]{background:var(--card);color:var(--acc-ink);box-shadow:0 1px 6px rgba(40,80,170,.18)}
.main{min-width:0;padding:0 32px 48px}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:14px;padding:22px 0 14px;background:linear-gradient(var(--bg1),transparent);backdrop-filter:blur(6px)}
.top .ttl{flex:1;min-width:0}
.top h1{font-size:28px;letter-spacing:-.03em;line-height:1.15}
.top h1:focus{outline:none}
.upd{font-size:13px;color:var(--mut)}
.mbrand,.mmenu{display:none}
.banner{display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--warn-bg);color:var(--warn);border-radius:16px;padding:12px 16px;margin:4px 0 16px;font-weight:600}
.banner .btn{margin-left:auto;min-height:38px}
.page{animation:rise .2s ease-out}
/* cards */
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:var(--shadow);padding:20px}
.card h2{font-size:17px;letter-spacing:-.01em}
.card .sub{font-size:13px;color:var(--mut);margin-top:2px}
.chead{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.chead .legend{margin-left:auto}
.greet{font-size:20px;font-weight:650;letter-spacing:-.02em;margin:2px 0 16px}
.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:14px;margin-bottom:18px}
.kpi{padding:16px 18px}
.kpi .l{font-size:13px;color:var(--mut);font-weight:600}
.kpi .v{font-size:34px;font-weight:800;letter-spacing:-.03em;line-height:1.15;margin:4px 0 2px}
.kpi .s{font-size:13px;color:var(--mut)}
.kpi.warn .v{color:var(--warn)}
.kpi.bad .v{color:var(--bad)}
.two{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:18px;margin-bottom:18px}
.stack{display:grid;gap:18px;align-content:start}
.legend{display:flex;gap:16px;font-size:13px;color:var(--mut)}
.legend i{display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:6px;vertical-align:-1px;background:var(--acc)}
.legend i.ln{height:3px;border-radius:2px;background:var(--c2);vertical-align:3px;width:16px}
.chartwrap{position:relative}
.chartwrap svg{width:100%;height:auto;overflow:visible}
.ax{font-size:11px;fill:var(--mut)}
.grid-l{stroke:var(--line);stroke-width:1}
.bar{fill:var(--acc);opacity:.78;transition:opacity .16s}
.col:hover .bar,.col:focus .bar,.col.on .bar{opacity:1}
.col:focus{outline:none}
.col:focus-visible .hit{stroke:var(--acc);stroke-width:2;rx:8}
.hit{fill:transparent}
.lnp{fill:none;stroke:var(--c2);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}
.dotp{fill:var(--c2);stroke:var(--card);stroke-width:2}
.tip{position:absolute;top:0;pointer-events:none;background:var(--ink);color:var(--card);border-radius:12px;padding:8px 12px;font-size:13px;line-height:1.45;box-shadow:0 8px 24px rgba(0,0,0,.25);opacity:0;transition:opacity .15s;z-index:3;white-space:nowrap}
.tip.on{opacity:1}
.tip b{display:block}
/* lists */
.rows{display:grid;gap:2px}
.row{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 10px;border-radius:14px;text-decoration:none;color:inherit;transition:background .16s}
a.row:hover{background:var(--acc-soft)}
.row .grow{flex:1;min-width:0}
.row .t{font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .m{font-size:13px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bgs{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;flex:0 1 auto;max-width:52%}
.av{--h:210;flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:16px;background:hsl(var(--h) 85% 91%);color:hsl(var(--h) 65% 26%)}
:root[data-theme=dark] .av{background:hsl(var(--h) 45% 24%);color:hsl(var(--h) 90% 88%)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .av{background:hsl(var(--h) 45% 24%);color:hsl(var(--h) 90% 88%)}}
.av.lg{width:52px;height:52px;font-size:21px}
.badge{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:99px;font-size:12px;font-weight:700;background:var(--acc-soft);color:var(--acc-ink);white-space:nowrap}
.badge.ok{background:var(--ok-bg);color:var(--ok)}
.badge.warn{background:var(--warn-bg);color:var(--warn)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}
.badge.mute{background:var(--field);color:var(--mut)}
.chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:99px;font-size:13px;background:var(--field);border:1px solid var(--line)}
.chip b{font-variant-numeric:tabular-nums}
.chip.bad{background:var(--bad-bg);border-color:transparent;color:var(--bad)}
.chip.warn{background:var(--warn-bg);border-color:transparent;color:var(--warn)}
.dots{display:inline-flex;gap:4px;align-items:center}
.dots i{width:9px;height:9px;border-radius:50%;background:var(--line);border:1px solid var(--mut)}
.dots i.f{background:var(--warn);border-color:var(--warn)}
.dots i.f.r{background:var(--bad);border-color:var(--bad)}
/* toolbar and segments */
.bar-t{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:16px}
.seg{display:inline-flex;gap:4px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:4px;flex-wrap:wrap;box-shadow:var(--shadow)}
.seg button{min-height:40px;padding:0 14px;border:0;border-radius:12px;background:none;color:var(--mut);font-weight:650;display:inline-flex;gap:8px;align-items:center;transition:background .16s,color .16s}
.seg button:hover{color:var(--ink)}
.seg button[aria-pressed=true]{background:var(--acc);color:#fff}
.seg .c{font-size:12px;padding:1px 7px;border-radius:99px;background:var(--field);color:var(--mut);font-variant-numeric:tabular-nums}
.seg button[aria-pressed=true] .c{background:rgba(255,255,255,.22);color:#fff}
.cases{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px}
.case{display:block;text-decoration:none;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:var(--shadow);padding:18px;transition:transform .16s,border-color .16s;position:relative;overflow:hidden}
.case:hover{transform:translateY(-2px);border-color:var(--acc)}
.case.young::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--bad)}
.case .hd{display:flex;gap:12px;align-items:center}
.case .nm{font-size:17px;font-weight:700;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.case .badges,.case .chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}
.case .ft{display:flex;gap:12px;justify-content:space-between;margin-top:14px;font-size:13px;color:var(--mut);align-items:center}
.pager{display:flex;align-items:center;justify-content:center;gap:14px;margin:22px 0 4px;color:var(--mut);font-size:14px}
.empty{display:grid;place-items:center;text-align:center;gap:6px;padding:40px 16px;color:var(--mut)}
.empty h2{color:var(--ink);font-size:20px}
.empty svg{margin-bottom:8px}
.il-a{fill:var(--acc-soft)}.il-b{fill:var(--acc)}.il-s{fill:var(--line)}.il-w{fill:none;stroke:#fff;stroke-width:6;stroke-linecap:round;stroke-linejoin:round}.il-p{fill:none;stroke:#F0A020;stroke-width:3;stroke-linecap:round}
/* people table */
.tblwrap{background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:var(--shadow);overflow:hidden}
.tbl{width:100%;border-collapse:collapse}
.tbl th{text-align:left;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut);font-weight:700;padding:0 14px;height:46px;border-bottom:1px solid var(--line);white-space:nowrap}
.tbl th button{border:0;background:none;font:inherit;text-transform:inherit;letter-spacing:inherit;color:inherit;display:inline-flex;gap:4px;align-items:center;min-height:40px;padding:0;font-weight:700}
.tbl th button:hover{color:var(--ink)}
.tbl td{padding:10px 14px;border-bottom:1px solid var(--line);font-size:14px}
.tbl tr:last-child td{border-bottom:0}
.tbl tbody tr:hover{background:var(--field)}
.only-m{display:none}
/* timeline */
.tl{list-style:none;margin:0;padding:0;position:relative}
.tl li{position:relative;padding:0 0 18px 30px}
.tl li::before{content:"";position:absolute;left:8px;top:18px;bottom:-2px;width:2px;background:var(--line)}
.tl li:last-child::before{display:none}
.tl li::after{content:"";position:absolute;left:2px;top:5px;width:14px;height:14px;border-radius:50%;background:var(--card);border:3px solid var(--acc)}
.tl li.bad::after{border-color:var(--bad)}.tl li.warn::after{border-color:var(--warn)}.tl li.ok::after{border-color:var(--ok)}.tl li.mute::after{border-color:var(--mut)}
.tl .h{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tl .h b{font-weight:700}
.tl .m{font-size:13px;color:var(--mut);margin-top:2px}
.note-t{background:var(--field);border-radius:12px;padding:8px 12px;margin-top:6px;font-size:14px;overflow-wrap:anywhere}
.tabs{display:inline-flex;margin-bottom:16px}
/* system */
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}
.tile{padding:18px}
.tile .hd{display:flex;align-items:center;gap:10px;font-weight:700}
.sdot{width:12px;height:12px;border-radius:50%;flex:none}
.sdot.ok{background:var(--c2);box-shadow:0 0 0 4px var(--ok-bg)}
.sdot.warn{background:#F0A020;box-shadow:0 0 0 4px var(--warn-bg)}
.tile .st{margin:10px 0 4px;font-size:22px;font-weight:800;letter-spacing:-.02em}
.tile .fix{font-size:13px;color:var(--warn);background:var(--warn-bg);border-radius:12px;padding:8px 12px;margin-top:10px}
.tile .fix code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}
.fbar{height:8px;border-radius:99px;background:var(--field);overflow:hidden;margin-top:6px}
.fbar i{display:block;height:100%;background:var(--acc);border-radius:99px}
.frow{padding:8px 0}
.frow div:first-child{display:flex;justify-content:space-between;gap:12px;font-size:14px}
.fbar.near i{background:#F0A020}.fbar.over i{background:var(--bad)}
.astats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:14px 0}
.astats div{background:var(--field);border-radius:14px;padding:12px 14px}
.astats b{display:block;font-size:20px;letter-spacing:-.02em}.astats span{font-size:13px;color:var(--mut)}
.bars{width:100%;height:auto;display:block}.bars rect{fill:var(--acc);opacity:.5}.bars rect.now{opacity:1}
.axis{display:flex;justify-content:space-between;font-size:12px;color:var(--mut);margin-top:4px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.alog{list-style:none;margin:0;padding:0}.alog li{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline;padding:9px 0;border-top:1px solid var(--line);font-size:14px;overflow-wrap:anywhere}
.alog .when{color:var(--mut);font-size:13px;min-width:78px}
/* layers: drawer, dialog, sheet */
#layers{position:relative;z-index:50}
.layer{position:fixed;inset:0;display:flex;opacity:0;transition:opacity .18s}
.layer.in{opacity:1}
.layer .scrim{position:absolute;inset:0;background:var(--scrim)}
.panel{position:relative;background:var(--card);color:var(--ink);box-shadow:0 20px 60px rgba(0,0,0,.3);display:flex;flex-direction:column;max-height:100%}
.layer.drawer{justify-content:flex-end}
.layer.drawer .panel{width:min(520px,100%);height:100%;border-radius:24px 0 0 24px;transform:translateX(30px);transition:transform .2s ease-out}
.layer.drawer.in .panel{transform:none}
.layer.dialog{align-items:center;justify-content:center;padding:16px}
.layer.dialog .panel{width:min(440px,100%);border-radius:24px;padding:26px;transform:scale(.97);transition:transform .18s}
.layer.dialog.in .panel{transform:none}
.layer.sheet{align-items:flex-end}
.layer.sheet .panel{width:100%;border-radius:24px 24px 0 0;padding:22px 18px calc(22px + env(safe-area-inset-bottom));transform:translateY(30px);transition:transform .2s}
.layer.sheet.in .panel{transform:none}
.dh{display:flex;align-items:center;gap:14px;padding:20px 22px 14px}
.db{padding:4px 22px 18px;overflow:auto;flex:1;display:grid;gap:18px;align-content:start}
.df{padding:14px 22px calc(16px + env(safe-area-inset-bottom));border-top:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap}
.df .btn{flex:1 1 auto}
.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.fact{background:var(--field);border-radius:14px;padding:10px 12px}
.fact .k{font-size:12px;color:var(--mut);font-weight:600}
.fact .v{font-size:20px;font-weight:800;letter-spacing:-.02em}
.callout{border-radius:14px;padding:12px 14px;font-weight:600}
.callout.bad{background:var(--bad-bg);color:var(--bad)}
.callout.warn{background:var(--warn-bg);color:var(--warn)}
.dlg h2{font-size:21px;letter-spacing:-.02em;margin-bottom:8px}
.dlg .btns{display:flex;gap:10px;justify-content:flex-end;margin-top:22px;flex-wrap:wrap}
h3.sec{font-size:13px;letter-spacing:.05em;text-transform:uppercase;color:var(--mut);margin-bottom:10px}
#toasts{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:80;display:grid;gap:8px;width:min(92vw,420px);pointer-events:none}
.toast{background:var(--ink);color:var(--card);border-radius:16px;padding:13px 18px;font-weight:650;box-shadow:0 12px 32px rgba(0,0,0,.28);display:flex;gap:10px;align-items:center;animation:rise .2s ease-out}
.toast.err{background:var(--bad);color:#fff}
/* mobile */
@media (max-width:759px){
.shell{display:block}
.side{position:fixed;left:0;right:0;bottom:0;top:auto;height:auto;z-index:20;flex-direction:row;padding:6px 6px calc(6px + env(safe-area-inset-bottom));border-right:0;border-top:1px solid var(--line);background:var(--card)}
.side .brand,.side .foot{display:none}
.nav{flex-direction:row;width:100%;gap:2px}
.nav a{flex:1;flex-direction:column;justify-content:center;gap:2px;min-height:52px;padding:4px 2px;font-size:11px;position:relative;text-align:center;border-radius:12px}
.nav a .badge-n{position:absolute;top:2px;left:50%;margin-left:8px;min-width:18px;height:18px;font-size:11px;padding:0 5px}
.main{padding:0 16px 96px}
.top{flex-wrap:wrap;padding:14px 0 8px;gap:8px}
.mbrand{display:inline-flex;order:1;flex:1}
.top .tbtn{order:2}
.mmenu{display:inline-grid}
.top .ttl{order:3;flex:1 0 100%}
.top h1{font-size:24px}
.kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.kpi{padding:14px}.kpi .v{font-size:28px}
.two{grid-template-columns:minmax(0,1fr)}
.cases{grid-template-columns:minmax(0,1fr)}
.card{padding:16px}
.layer.drawer .panel{width:100%;border-radius:0;transform:translateY(30px)}
.layer.drawer.in .panel{transform:none}
.tblwrap{background:none;border:0;box-shadow:none;border-radius:0;overflow:visible}
.tbl thead{display:none}.tbl,.tbl tbody,.tbl tr,.tbl td{display:block}
.tbl tr{background:var(--card);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow);margin:0 0 12px;padding:12px 14px}
.tbl td{display:flex;justify-content:space-between;gap:14px;padding:4px 0;border:0}
.tbl td::before{content:attr(data-l);color:var(--mut);font-size:13px}
.tbl td.nm-c{font-weight:700;font-size:16px}
.tbl td.nm-c::before{content:none}
.tbl tbody tr:hover{background:var(--card)}
.only-m{display:block}
.seg{width:100%}.seg button{flex:1 1 auto;justify-content:center;padding:0 10px}
.search{max-width:none}
.facts{grid-template-columns:repeat(3,1fr)}
}
/* growth card */
:root{--ch1:#2F62EE;--ch2:#0B8A5E}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--ch1:#7BA2FF;--ch2:#34E0A1}}
:root[data-theme=dark]{--ch1:#7BA2FF;--ch2:#34E0A1}
.gr .chead{margin-bottom:10px}
.gtabs{display:flex;gap:4px;background:var(--field);border:1px solid var(--line);border-radius:16px;padding:4px;margin-bottom:12px;flex-wrap:wrap}
.gtabs button{min-height:40px;padding:0 14px;border:0;border-radius:12px;background:none;color:var(--mut);font-weight:650}
.gtabs button:hover{color:var(--ink)}
.gtabs button[aria-selected=true]{background:var(--acc);color:#fff}
.gtools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.gtools .sp{flex:1}
.gr .seg{box-shadow:none;background:var(--field)}
.gr .seg button{min-height:36px;padding:0 12px;font-size:14px}
.gr .seg button[aria-disabled=true]{opacity:.5;cursor:default}
.vb{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;border-radius:99px;background:var(--acc);color:#fff;font-size:11px;font-weight:700}
.gopt{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;background:var(--field);border:1px solid var(--line);border-radius:16px;padding:12px;margin-bottom:12px}
.gopt .g{display:grid;gap:6px;min-width:0}
.gopt .l{font-size:12px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.tg{min-height:40px;padding:0 14px;border:1px solid var(--line);background:var(--card);border-radius:12px;font-weight:650;display:inline-flex;align-items:center;gap:8px;text-align:left}
.tg[aria-pressed=true]{background:var(--acc-soft);color:var(--acc-ink);border-color:var(--acc)}
.tg[aria-disabled=true]{opacity:.6;cursor:default}
.hint{font-size:12px;color:var(--mut);max-width:240px}
.gst{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:10px}
.gt{background:var(--field);border-radius:14px;padding:10px 12px;min-width:0}
.gt .l{font-size:12px;color:var(--mut);font-weight:600}
.gt .v{font-size:24px;font-weight:800;letter-spacing:-.02em;line-height:1.2;font-variant-numeric:tabular-nums}
.gt .s{font-size:12px;color:var(--mut)}
.cmp{font-size:13px;margin:0 0 8px;font-weight:650}.cmp.up{color:var(--ok)}.cmp.dn{color:var(--bad)}.cmp.fl{color:var(--mut)}
.fnote{font-size:12.5px;color:var(--mut);margin-top:6px}
.glegend{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--mut);margin:0 0 6px}
.sw{display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:6px;vertical-align:-1px}
.sw.c1{background:var(--ch1)}.sw.c2{background:var(--ch2)}
.sw.ln{height:3px;width:16px;border-radius:2px;vertical-align:3px}
.sw.pv{background:none;border-top:3px dashed var(--ch1);height:0;border-radius:0;width:16px;vertical-align:3px;opacity:.7}
.tip .tr{display:block}.tip .tv{font-weight:700}
.gsvg{width:100%;height:auto;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.gsvg:focus-visible{outline:3px solid var(--acc);outline-offset:2px;border-radius:8px}
.bar1{fill:var(--ch1)}.bar2{fill:var(--ch2)}.bar1.pv{fill:none;stroke:var(--ch1);stroke-width:1.5;stroke-dasharray:3 2;opacity:.75}
.lt{opacity:.5}
.ln1,.ln2{fill:none;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.ln1{stroke:var(--ch1)}.ln2{stroke:var(--ch2)}.ln1.pv{stroke-dasharray:5 4;opacity:.55;stroke-width:2}
.ar1{fill:var(--ch1);opacity:.16}
.dt1{fill:var(--ch1);stroke:var(--card);stroke-width:2}.dt2{fill:var(--ch2);stroke:var(--card);stroke-width:2}.dt1.hl,.dt2.hl{fill:var(--card)}.dt1.hl{stroke:var(--ch1)}.dt2.hl{stroke:var(--ch2)}
.dt1.big,.dt2.big{stroke-width:2.5}
.band{fill:var(--acc-soft)}
.ax.today{fill:var(--acc-ink);font-weight:700}
.tick-t{stroke:var(--acc-ink);stroke-width:2}
.anim .bar1,.anim .bar2{transform-box:fill-box;transform-origin:50% 100%;animation:gbar .45s ease-out}
@keyframes gbar{from{transform:scaleY(.05)}}
.gtw{max-height:440px;overflow:auto;border-radius:16px;border:1px solid var(--line)}
.gtw .tbl th{position:sticky;top:0;background:var(--card);z-index:1}
.gtw .tbl td.nv{text-align:right}.gtw .tbl th.nv{text-align:right}
.tbl tr.tot td{font-weight:700;background:var(--field)}
.tbl th[aria-sort] button{color:var(--acc-ink)}
.srt{margin:0 0 10px;max-width:260px}
@media (max-width:759px){
.gst{gap:8px}.gt{padding:8px 10px}.gt .v{font-size:19px}
.gtabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.gtabs button{padding:0 6px}
.gtools .seg{flex:1 1 100%}.gtools .sp{display:none}.gtools .btn{flex:1}.gtools .btn .lbl{display:none}.gopt{flex-direction:column;gap:12px}
.gtw{max-height:62vh;border:0;overflow:auto}.gtw .tbl td.nv{text-align:left}
.tbl tr.tot{background:var(--field)}
}
.layer.dialog.fs .panel{width:min(1240px,100%);height:min(94vh,900px);padding:16px 20px;border-radius:20px}
.fs{display:flex;flex-direction:column;flex:1;min-height:0;gap:8px}
.fsh{display:flex;align-items:center;gap:12px}.fsh h2{flex:1;font-size:18px}
.fsbox{flex:1;min-height:0;overflow:auto}
.fsbox .gtw{max-height:none}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style></head>
<body>
<div id="gate" hidden></div>
<div id="app" class="shell" hidden>
<aside class="side"><a class="brand" href="#/overview" aria-label="Bolo Admin home">bolo<b>.</b><small>Admin</small></a>
<nav class="nav" id="nav" aria-label="Admin pages"></nav>
<div class="foot"><div class="tsw" role="group" aria-label="Colour theme" id="tsw1"></div><button class="btn sm" id="out1" type="button"></button></div></aside>
<div class="main"><header class="top"><a class="brand mbrand" href="#/overview" aria-label="Bolo Admin home">bolo<b>.</b><small>Admin</small></a>
<div class="ttl"><h1 id="ttl" tabindex="-1"></h1><div class="upd" id="upd" aria-live="off"></div></div>
<div class="tbtn" style="display:flex;gap:8px"><button class="btn icon" id="rf" type="button" aria-label="Refresh now"></button><button class="btn icon mmenu" id="mm" type="button" aria-label="Menu" aria-haspopup="dialog"></button></div></header>
<div id="banner" role="alert"></div>
<main id="main" tabindex="-1"></main></div>
</div>
<div id="layers"></div>
<div id="toasts" role="status" aria-live="polite"></div>
<script>
(function () {
'use strict';
var KEYN = 'boloAdminKey', THEMEN = 'boloAdminTheme', TZ = 'Asia/Kolkata';

/* ---------- tiny helpers: DOM is always built with textContent, never with HTML strings ---------- */
function $(s, r) { return (r || document).querySelector(s); }
function setAttrs(e, a) {
  for (var k in a) {
    var v = a[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.setAttribute('class', v);
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
}
function add(e, kids) {
  if (kids == null || kids === false) return;
  if (!Array.isArray(kids)) kids = [kids];
  kids.forEach(function (c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) add(e, c);
    else e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  });
}
function h(tag, a, kids) { var e = document.createElement(tag); if (a) setAttrs(e, a); add(e, kids); return e; }
var NS = 'http://www.w3.org/2000/svg';
function S(tag, a, kids) { var e = document.createElementNS(NS, tag); if (a) setAttrs(e, a); add(e, kids); return e; }
function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
function num(n) { return Number(n || 0).toLocaleString('en-IN'); }
var ICONS = {
  home: ['M3 11l9-8 9 8', 'M5 9.5V20h14V9.5'], flag: ['M5 21V4', 'M5 4h12l-2 4 2 4H5'],
  users: ['M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1', 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7', 'M21 20v-1a4 4 0 0 0-3-3.9', 'M16 4.1a3.5 3.5 0 0 1 0 6.8'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M12 7v5l3 2'], server: ['M4 4h16v6H4z', 'M4 14h16v6H4z', 'M8 7h.01', 'M8 17h.01'],
  chart: ['M4 20V11', 'M10 20V4', 'M16 20v-6', 'M22 20H2'], refresh: ['M20 11a8 8 0 1 0-2.3 6', 'M20 4v7h-7'], menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  moon: ['M21 13.5A8.5 8.5 0 1 1 10.5 3a6.5 6.5 0 0 0 10.5 10.5z'], auto: ['M3 4h18v12H3z', 'M8 20h8', 'M12 16v4'],
  out: ['M9 21H5V3h4', 'M16 17l5-5-5-5', 'M21 12H9'], eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6'],
  eyeoff: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', 'M3 3l18 18'], x: ['M18 6L6 18', 'M6 6l12 12'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14', 'M21 21l-4.3-4.3'], check: ['M5 12l5 5L20 7'],
  alert: ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'], up: ['M6 15l6-6 6 6'], down: ['M6 9l6 6 6-6'], left: ['M15 6l-6 6 6 6'], right: ['M9 6l6 6-6 6'],
  lock: ['M5 11h14v10H5z', 'M8 11V8a4 4 0 0 1 8 0v3'], mail: ['M3 5h18v14H3z', 'M3 6l9 7 9-7'],
  expand: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'], download: ['M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14'], book: ['M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z', 'M19 19v2H6a2 2 0 0 1-2-2', 'M9 7h6'], swap: ['M7 7h13', 'M16 3l4 4-4 4', 'M17 17H4', 'M8 13l-4 4 4 4'],
  sliders: ['M4 7h9', 'M17 7h3', 'M4 17h3', 'M11 17h9', 'M15 4v6', 'M9 14v6']
};
function icon(n, s) {
  return S('svg', { viewBox: '0 0 24 24', width: s || 20, height: s || 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    ICONS[n].map(function (d) { return S('path', { d: d }); }));
}
function ibtn(n, text, extra) { return [icon(n, 18), text ? h('span', null, text) : null, extra]; }

/* ---------- time ---------- */
var fDT = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
var fTM = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
var fD = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' });
var fWD = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' });
function dt(s) { var d = new Date(s); return isNaN(d) ? '-' : fDT.format(d); }
function dOnly(s) { var d = new Date(s); return isNaN(d) ? '-' : fD.format(d); }
function dayDate(day) { return new Date(day + 'T12:00:00Z'); }
function rel(s) {
  var d = typeof s === 'number' ? s : Date.parse(s); if (isNaN(d)) return '-';
  var m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  var hh = Math.round(m / 60); if (hh < 24) return hh + ' h ago';
  var dd = Math.round(hh / 24); return dd === 1 ? 'yesterday' : dd + ' days ago';
}
function left(ms) {
  var m = Math.round((ms - Date.now()) / 60000); if (m < 1) return 'ending now';
  if (m < 90) return m + ' min left'; var hh = Math.round(m / 60); if (hh < 36) return hh + ' h left';
  return Math.round(hh / 24) + ' days left';
}
function until(ms) {
  var m = Math.round((ms - Date.now()) / 60000); if (m < 1) return 'any moment';
  if (m < 90) return 'in ' + m + ' min'; var hh = Math.round(m / 60); if (hh < 36) return 'in ' + hh + ' h';
  return 'in ' + Math.round(hh / 24) + ' days';
}
function dur(sec) { var d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60); return d ? d + ' d ' + hh + ' h' : hh ? hh + ' h ' + m + ' min' : m + ' min'; }
function callLen(n) { return n > 0 ? 'Call ' + Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') : 'No call time'; }
var REASON = { harassment: 'Harassment', inappropriate: 'Inappropriate', spam: 'Spam', underage: 'Under-age', personal_info: 'Personal info', other: 'Other' };
var reasonName = function (r) { return REASON[r] || String(r || 'Other'); };
function hue(s) { var x = 7; s = String(s || '?'); for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) % 360; return x; }
function avatar(name, big) { var n = String(name || '?'); return h('span', { class: 'av' + (big ? ' lg' : ''), style: '--h:' + hue(n), 'aria-hidden': 'true' }, n.charAt(0).toUpperCase()); }

/* ---------- storage (every access may throw in a private window) ---------- */
function sget(st, k) { try { return window[st].getItem(k); } catch (e) { return null; } }
function sset(st, k, v) { try { window[st].setItem(k, v); } catch (e) { /* ignore */ } }
function sdel(st, k) { try { window[st].removeItem(k); } catch (e) { /* ignore */ } }
var key = sget('sessionStorage', KEYN) || sget('localStorage', KEYN) || '';
function keepKey(k, keep) {
  sdel('sessionStorage', KEYN); sdel('localStorage', KEYN);
  sset(keep ? 'localStorage' : 'sessionStorage', KEYN, k); key = k;
}

/* ---------- theme ---------- */
var theme = sget('localStorage', THEMEN) || 'auto';
function applyTheme() {
  var r = document.documentElement;
  if (theme === 'light' || theme === 'dark') r.setAttribute('data-theme', theme); else r.removeAttribute('data-theme');
  var bs = document.querySelectorAll('.tsw button');
  for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', String(bs[i].getAttribute('data-t') === theme));
}
function themeSwitch(id) {
  var box = id ? $(id) : h('div', { class: 'tsw', role: 'group', 'aria-label': 'Colour theme' });
  [['light', 'sun', 'Light'], ['dark', 'moon', 'Dark'], ['auto', 'auto', 'Auto']].forEach(function (t) {
    box.appendChild(h('button', { type: 'button', 'data-t': t[0], 'aria-pressed': 'false', onclick: function () { theme = t[0]; sset('localStorage', THEMEN, theme); applyTheme(); } }, [icon(t[1], 15), t[2]]));
  });
  return box;
}
applyTheme();

/* ---------- network ---------- */
function api(path, body, k) {
  var ctl = new AbortController();
  var timer = setTimeout(function () { ctl.abort(); }, 15000);
  var init = { method: body ? 'POST' : 'GET', headers: { 'X-Admin-Key': k == null ? key : k }, signal: ctl.signal, cache: 'no-store', credentials: 'omit' };
  if (body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  return fetch(path, init).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { clearTimeout(timer); return { status: r.status, json: j }; });
  }, function () { clearTimeout(timer); var e = new Error('network'); e.net = true; throw e; });
}
/* for pages: a 401 / 429 / 503 sends the person back to the sign-in screen */
function call(path, body) {
  return api(path, body).then(function (r) {
    if (r.status === 401) { signOut('Please sign in again.'); var e = new Error('401'); e.handled = true; throw e; }
    if (r.status === 429 && r.json.error === 'TOO_MANY') { signOut(tooMany(r.json.retryIn)); var e2 = new Error('429'); e2.handled = true; throw e2; }
    if (r.status === 503 && r.json.error === 'KEY_WEAK') { signOut('', 'weak'); var e3 = new Error('weak'); e3.handled = true; throw e3; }
    return r;
  });
}
function tooMany(sec) { var m = Math.max(1, Math.ceil((sec || 60) / 60)); return 'Too many tries. Try again in ' + m + ' minute' + (m === 1 ? '' : 's') + '.'; }
function showBanner(text, retry) {
  var b = clear($('#banner'));
  b.appendChild(h('div', { class: 'banner' }, [icon('alert', 20), h('span', null, text), retry ? h('button', { class: 'btn sm', type: 'button', onclick: retry }, 'Try again') : null]));
}
function hideBanner() { clear($('#banner')); }
function failed(retry) {
  return function (e) {
    if (e && e.handled) return;
    showBanner(e && e.net ? 'Cannot reach the server right now. Check your connection.' : 'Something went wrong while loading.', retry);
  };
}

/* ---------- toasts ---------- */
function toast(text, bad) {
  var t = h('div', { class: 'toast' + (bad ? ' err' : '') }, [icon(bad ? 'alert' : 'check', 18), h('span', null, text)]);
  $('#toasts').appendChild(t);
  setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, bad ? 7000 : 4200);
}

/* ---------- layers: drawer, dialog, sheet (focus is trapped, Esc closes the top one) ---------- */
var layers = [];
var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function setInert(el, on) { if (on) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); } else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); } }
function syncInert() {
  setInert($('#app'), layers.length > 0);
  layers.forEach(function (l, i) { setInert(l.el, i < layers.length - 1); });
}
function openLayer(kind, titleId, content, onClose) {
  var prev = document.activeElement;
  var panel = h('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }, content);
  var scrim = h('div', { class: 'scrim' });
  var el = h('div', { class: 'layer ' + kind }, [scrim, panel]);
  var L = { el: el, panel: panel };
  L.close = function () {
    var i = layers.indexOf(L); if (i < 0) return;
    layers.splice(i, 1); el.classList.remove('in');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 190);
    syncInert();
    if (prev && document.contains(prev) && prev.focus) prev.focus();
    if (onClose) onClose();
  };
  scrim.addEventListener('click', L.close);
  $('#layers').appendChild(el); layers.push(L); syncInert();
  requestAnimationFrame(function () { el.classList.add('in'); });
  var first = panel.querySelector('[data-autofocus]') || panel.querySelector(FOCUSABLE) || panel;
  setTimeout(function () { first.focus(); }, 30);
  return L;
}
document.addEventListener('keydown', function (e) {
  var top = layers[layers.length - 1]; if (!top) return;
  if (e.key === 'Escape') { e.preventDefault(); top.close(); return; }
  if (e.key !== 'Tab') return;
  var f = [].slice.call(top.panel.querySelectorAll(FOCUSABLE)); if (!f.length) { e.preventDefault(); return; }
  var a = document.activeElement;
  if (e.shiftKey && (a === f[0] || !top.panel.contains(a))) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (a === f[f.length - 1] || !top.panel.contains(a))) { e.preventDefault(); f[0].focus(); }
});
/* a question with two buttons; resolves true when confirmed */
function confirmBox(title, text, yes, danger) {
  return new Promise(function (resolve) {
    var answered = false;
    function end(v) { if (!answered) { answered = true; resolve(v); } }
    var L = openLayer('dialog', 'dlgT', h('div', { class: 'dlg' }, [
      h('h2', { id: 'dlgT' }, title), h('p', { class: 'mut' }, text),
      h('div', { class: 'btns' }, [
        h('button', { class: 'btn', type: 'button', 'data-autofocus': '', onclick: function () { end(false); L.close(); } }, 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'bad' : 'pri'), type: 'button', onclick: function () { end(true); L.close(); } }, yes)])]), function () { end(false); });
  });
}
function pagerEl(total, off, size, go) {
  if (total <= size) return null;
  var to = Math.min(total, off + size);
  return h('div', { class: 'pager' }, [
    h('button', { class: 'btn sm', type: 'button', disabled: off <= 0, 'aria-label': 'Previous page', onclick: function () { go(Math.max(0, off - size)); } }, ibtn('left', 'Previous')),
    h('span', { class: 'num' }, num(off + 1) + '–' + num(to) + ' of ' + num(total)),
    h('button', { class: 'btn sm', type: 'button', disabled: to >= total, 'aria-label': 'Next page', onclick: function () { go(off + size); } }, ibtn('right', 'Next'))]);
}
function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
function searchBox(label, ph, onInput) {
  var inp = h('input', { class: 'field', type: 'search', id: 'q' + Math.random().toString(36).slice(2, 7), placeholder: ph, autocomplete: 'off', maxlength: 40, 'aria-label': label, oninput: debounce(function () { onInput(inp.value.trim()); }, 250) });
  return [h('div', { class: 'search' }, [icon('search', 18), inp]), inp];
}
function emptyBox(title, text, art) {
  var il = S('svg', { viewBox: '0 0 200 150', width: 200, height: 150, 'aria-hidden': 'true', focusable: 'false' }, [
    S('ellipse', { cx: 100, cy: 130, rx: 72, ry: 9, class: 'il-s' }), S('circle', { cx: 100, cy: 68, r: 46, class: 'il-a' }), S('circle', { cx: 100, cy: 68, r: 31, class: 'il-b' }),
    S('path', { d: 'M85 69l10 10 21-24', class: 'il-w' }), S('path', { d: 'M38 36v14M31 43h14', class: 'il-p' }), S('path', { d: 'M164 30v10M159 35h10', class: 'il-p' }),
    S('path', { d: 'M158 98v10M153 103h10', class: 'il-p' }), S('rect', { x: 26, y: 92, width: 34, height: 12, rx: 6, class: 'il-a' }), S('rect', { x: 142, y: 56, width: 28, height: 10, rx: 5, class: 'il-a' })]);
  return h('div', { class: 'empty' }, [art === false ? null : il, h('h2', null, title), h('p', null, text)]);
}

/* ---------- sign-in gate ---------- */
var gateEl = $('#gate'), appEl = $('#app'), booted = false;
function showGate(mode, msg) {
  appEl.hidden = true; gateEl.hidden = false; clear(gateEl);
  var card = h('div', { class: 'gcard' }, [h('div', { class: 'brand' }, ['bolo', h('b', null, '.'), h('small', null, 'Admin')])]);
  gateEl.appendChild(card);
  if (mode === 'off' || mode === 'weak') {
    card.appendChild(h('div', { class: 'gicon' }, icon(mode === 'off' ? 'lock' : 'alert', 28)));
    card.appendChild(h('h1', { id: 'gt' }, mode === 'off' ? 'Admin is not set up' : 'The admin key is too short'));
    card.appendChild(h('p', { class: 'mut', role: 'status' }, mode === 'off' ? 'Admin is not set up on this server. Ask your developer to set ADMIN_KEY.' : 'The admin key is too short. Ask your developer to set a longer ADMIN_KEY (at least 16 characters).'));
    return;
  }
  var err = h('div', { class: 'gerr', role: 'alert', hidden: !msg }, msg || '');
  var inp = h('input', { class: 'field', id: 'gk', type: 'password', autocomplete: 'current-password', required: true, spellcheck: 'false', autocapitalize: 'off', 'data-autofocus': '' });
  var eye = h('button', { type: 'button', 'aria-label': 'Show key', 'aria-pressed': 'false', onclick: function () {
    var show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
    clear(eye).appendChild(icon(show ? 'eyeoff' : 'eye', 20)); inp.focus();
  } }, icon('eye', 20));
  var keep = h('input', { type: 'checkbox', id: 'gkeep' });
  var go = h('button', { class: 'btn pri', type: 'submit' }, 'Open dashboard');
  var form = h('form', { novalidate: true, onsubmit: function (e) {
    e.preventDefault();
    var k = inp.value.trim(); if (!k) { fail('Type the admin key first.'); return; }
    go.disabled = true; go.classList.add('busy'); err.hidden = true;
    api('/api/admin/login', {}, k).then(function (r) {
      if (r.status === 200) { keepKey(k, keep.checked); start(); return; }
      if (r.status === 429) fail(tooMany(r.json.retryIn));
      else if (r.status === 503) showGate('weak');
      else if (r.status === 401 && r.json.error === 'BAD_KEY') fail('That key is not right. Try again.');
      else fail('Something went wrong. Try again.');
    }, function () { fail('Cannot reach the server. Check your connection.'); });
    function fail(t) { go.disabled = false; go.classList.remove('busy'); err.textContent = t; err.hidden = false; card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); inp.focus(); }
  } }, [
    h('div', null, [h('label', { class: 'lbl', for: 'gk' }, 'Admin key'), h('div', { class: 'pw' }, [inp, eye])]),
    h('label', { class: 'chk', for: 'gkeep' }, [keep, 'Keep me signed in on this device']), err, go]);
  card.appendChild(h('h1', { id: 'gt' }, 'Admin sign-in'));
  card.appendChild(h('p', { class: 'mut' }, 'Enter the admin key to open the dashboard.'));
  card.appendChild(form);
  card.appendChild(h('p', { class: 'gnote', style: 'margin-top:16px' }, 'The key stays in this browser only.'));
  setTimeout(function () { inp.focus(); }, 30);
}
function signOut(msg, mode) {
  sdel('sessionStorage', KEYN); sdel('localStorage', KEYN); key = '';
  while (layers.length) layers[layers.length - 1].close();
  if (current && current.destroy) current.destroy(); current = null; curName = '';
  showGate(mode || 'form', msg || '');
  if (!msg && !mode && history.replaceState) history.replaceState(null, '', location.pathname);
}
/* is there a key at all? (the only call that needs no key) */
function boot() {
  fetch('/api/admin/ping', { cache: 'no-store', credentials: 'omit' }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.configured) return showGate('off');
    if (j.weak) return showGate('weak');
    if (key) start(); else showGate('form');
  }, function () { showGate('form', 'Cannot reach the server. Check your connection.'); });
}

/* ---------- shell ---------- */
var NAV = [['overview', 'Overview', 'home'], ['reports', 'Reports', 'flag'], ['people', 'People', 'users'], ['activity', 'Activity', 'clock'], ['product', 'Product', 'chart'], ['grievances', 'Grievances', 'mail'], ['learning', 'Learning', 'book'], ['exchange', 'Exchange', 'swap'], ['system', 'System', 'server']];
var current = null, curName = '', lastOk = 0;
function buildShell() {
  var nav = $('#nav');
  NAV.forEach(function (n) {
    nav.appendChild(h('a', { href: '#/' + n[0], 'data-r': n[0] }, [icon(n[2], 20), h('span', null, n[1]), n[0] === 'reports' ? h('span', { class: 'badge-n', id: 'nb', hidden: true }) : null]));
  });
  themeSwitch('#tsw1');
  $('#out1').appendChild(icon('out', 18)); $('#out1').appendChild(h('span', null, 'Sign out')); $('#out1').addEventListener('click', function () { signOut(''); });
  $('#rf').appendChild(icon('refresh', 20));
  $('#rf').addEventListener('click', function () { refreshAll(true); });
  $('#mm').appendChild(icon('menu', 20));
  $('#mm').addEventListener('click', function () {
    var sw = h('div', { class: 'tsw', role: 'group', 'aria-label': 'Colour theme' });
    [['light', 'sun', 'Light'], ['dark', 'moon', 'Dark'], ['auto', 'auto', 'Auto']].forEach(function (t) {
      sw.appendChild(h('button', { type: 'button', 'data-t': t[0], 'aria-pressed': String(theme === t[0]), onclick: function () { theme = t[0]; sset('localStorage', THEMEN, theme); applyTheme(); } }, [icon(t[1], 15), t[2]]));
    });
    var L = openLayer('sheet', 'shT', [h('h2', { id: 'shT', class: 'sr' }, 'Menu'), h('div', { style: 'display:grid;gap:14px' }, [h('div', { class: 'mut', style: 'font-weight:650' }, 'Colour theme'), sw,
      h('button', { class: 'btn', type: 'button', onclick: function () { L.close(); signOut(''); } }, ibtn('out', 'Sign out'))])]);
  });
}
function setBadge(n) { var b = $('#nb'); if (!b) return; b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n || ''); b.setAttribute('aria-label', n + ' open reports'); }
function refreshBadge() { return call('/api/admin/mod/queue?status=open&limit=1').then(function (r) { if (r.json.counts) setBadge(r.json.counts.open); }, function () { /* the page shows its own error */ }); }
function stamp() { lastOk = Date.now(); $('#upd').textContent = 'Updated ' + fTM.format(new Date()); }
function refreshAll(manual) {
  if (!current || !key) return Promise.resolve();
  var rf = $('#rf'); rf.classList.add('spin'); rf.disabled = true;
  return Promise.all([current.refresh(), refreshBadge()]).then(function () { hideBanner(); stamp(); if (manual) toast('Up to date'); }, failed(function () { refreshAll(true); })).then(function () { rf.classList.remove('spin'); rf.disabled = false; });
}
function route() {
  if (!key) return;
  var parts = location.hash.replace(/^#\/?/, '').split('/');
  var name = parts[0], arg = parts[1] ? decodeURIComponent(parts[1]) : '';
  if (!PAGES[name]) { location.replace('#/overview'); return; }
  if (name !== curName) {
    if (current && current.destroy) current.destroy();
    while (layers.length) layers[layers.length - 1].close();
    var main = clear($('#main')); hideBanner();
    var box = h('div', { class: 'page' }); main.appendChild(box);
    curName = name; current = PAGES[name](box);
    $('#ttl').textContent = NAV.filter(function (n) { return n[0] === name; })[0][1];
    document.title = $('#ttl').textContent + ' · Bolo Admin';
    [].forEach.call(document.querySelectorAll('#nav a'), function (a) { if (a.getAttribute('data-r') === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#ttl').focus({ preventScroll: true });
    refreshAll(false);
  }
  if (current && current.arg) current.arg(arg);
}
function start() {
  gateEl.hidden = true; appEl.hidden = false;
  if (!booted) { buildShell(); booted = true; applyTheme(); }
  if (!location.hash) history.replaceState(null, '', '#/overview');
  curName = ''; route();
}
window.addEventListener('hashchange', route);
setInterval(function () { if (!document.hidden && key && current && !layers.length) refreshAll(false); }, 60000);
document.addEventListener('visibilitychange', function () { if (!document.hidden && key && current && Date.now() - lastOk > 60000) refreshAll(false); });

/* ---------- Overview ---------- */
function niceMax(v) { var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)); var f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }
function greeting() { var hr = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date())); return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'; }
/* ---------- App growth card (chart, table, compare, CSV) ---------- */
var CHN = 'boloAdminChart';
var GTYPES = [['bars', 'Bars'], ['line', 'Line'], ['area', 'Area'], ['table', 'Table']];
var GMET = [
  { id: 'growth', label: 'Growth', def: 'area', sub: 'How many accounts you have, day by day.' },
  { id: 'new', label: 'New accounts', def: 'bars', sub: 'How many people created an account each day.' },
  { id: 'signins', label: 'Sign-ins', def: 'bars', sub: 'How many times people signed in each day, and how many different people that was.' },
  { id: 'dau', label: 'Daily active', def: 'bars', sub: 'How many different people used the app each day.' },
  { id: 'stick', label: 'Stickiness', def: 'line', sub: 'How many of your monthly users come back on a typical day (people active that day divided by people active in the last 30 days).' },
  { id: 'ret', label: 'Retention', def: 'bars', sub: 'Of the people who created an account, how many came back on a later day. D1 is the next day, D7 is within 7 days.' }];
var fMon = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' });
var fMonL = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
function addDays(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function mondayOf(d) { return addDays(d, -((dayDate(d).getUTCDay() + 6) % 7)); }
function dShort(d) { return dOnly(dayDate(d)); }
function dLong(d) { return fWD.format(dayDate(d)) + ' ' + dShort(d); }
function fnum(v) { return v == null ? '–' : Number.isInteger(v) ? num(v) : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 }); }
function fval(v, f) { return v == null ? '–' : fnum(Math.round(v * 10) / 10) + (f === 'p' ? '%' : ''); }
function nn(v) { return v != null; }
function agg(vals, idx, how) {
  var s = 0, c = 0, l = null, i, v;
  for (i = 0; i < idx.length; i++) { v = vals[idx[i]]; if (v == null) continue; s += v; c++; l = v; }
  return !c ? null : how === 'sum' ? s : how === 'avg' ? s / c : l;
}
function cumul(a) { var r = 0, seen = false; return a.map(function (v) { if (v == null) return seen ? r : null; seen = true; r += v; return r; }); }
function niceTicks(lo, hi) {
  var raw = Math.max(1, Math.ceil((hi - lo) / 4)), p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / p, step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
  for (var v = a; v <= b + 1e-9; v += step) out.push(v);
  return out;
}
/* a smooth line that never goes above the highest or below the lowest point (monotone cubic) */
function smooth(p) {
  var n = p.length, d = 'M' + p[0][0].toFixed(1) + ' ' + p[0][1].toFixed(1), dx = [], dd = [], m = [], k, a, b, s, t;
  if (n === 1) return d;
  if (n === 2) return d + 'L' + p[1][0].toFixed(1) + ' ' + p[1][1].toFixed(1);
  for (k = 0; k < n - 1; k++) { dx[k] = p[k + 1][0] - p[k][0]; dd[k] = (p[k + 1][1] - p[k][1]) / dx[k]; }
  m[0] = dd[0]; m[n - 1] = dd[n - 2];
  for (k = 1; k < n - 1; k++) m[k] = dd[k - 1] * dd[k] <= 0 ? 0 : (dd[k - 1] + dd[k]) / 2;
  for (k = 0; k < n - 1; k++) {
    if (dd[k] === 0) { m[k] = 0; m[k + 1] = 0; continue; }
    a = m[k] / dd[k]; b = m[k + 1] / dd[k]; s = a * a + b * b;
    if (s > 9) { t = 3 / Math.sqrt(s); m[k] = t * a * dd[k]; m[k + 1] = t * b * dd[k]; }
  }
  for (k = 0; k < n - 1; k++) d += 'C' + (p[k][0] + dx[k] / 3).toFixed(1) + ' ' + (p[k][1] + m[k] * dx[k] / 3).toFixed(1) + ' ' + (p[k + 1][0] - dx[k] / 3).toFixed(1) + ' ' + (p[k + 1][1] - m[k + 1] * dx[k] / 3).toFixed(1) + ' ' + p[k + 1][0].toFixed(1) + ' ' + p[k + 1][1].toFixed(1);
  return d;
}
/* group days (or cohorts) into days, Monday-start weeks or months; the unfinished or cut-off ones are marked */
function buckets(D, g, last) {
  var out = [], cur = null, i, d, k;
  for (i = 0; i < D.length; i++) {
    d = D[i].day; k = g === 'day' ? d : g === 'week' ? mondayOf(d) : d.slice(0, 7);
    if (!cur || cur.key !== k) { cur = { key: k, idx: [], start: d }; out.push(cur); }
    cur.idx.push(i); cur.end = d;
  }
  out.forEach(function (b) {
    var cs = g === 'month' ? b.key + '-01' : b.key;
    var ce = g === 'day' ? b.key : g === 'week' ? addDays(b.key, 6) : b.key + '-' + String(new Date(Date.UTC(+b.key.slice(0, 4), +b.key.slice(5, 7), 0)).getUTCDate()).padStart(2, '0');
    var full = g === 'day' ? 1 : g === 'week' ? 7 : +ce.slice(8), tags = [];
    b.n = b.idx.length; b.sofar = g === 'day' ? b.end === last : ce > last; b.cut = b.start > cs;
    if (b.sofar) tags.push(g === 'day' ? 'today so far' : 'so far');
    if (b.cut && g !== 'day') tags.push(b.n + ' of ' + full + ' days');
    b.tag = tags.join(', '); b.light = b.sofar || (b.cut && g !== 'day');
    b.short = g === 'day' ? dShort(b.key) : g === 'week' ? 'w/c ' + dShort(b.key) : fMon.format(dayDate(cs));
    b.long = g === 'day' ? dLong(b.key) : g === 'week' ? 'Week of ' + dShort(b.key) + ' to ' + dShort(ce) : fMonL.format(dayDate(cs));
    b.now = g === 'day' ? 'Today' : g === 'week' ? 'This week' : 'This month';
  });
  return out;
}
function dayVals(days, af, sp) {
  if (sp.k === 'ma7') {
    return days.map(function (d, i) {
      if (i < 6) return null; var s = 0, j;
      for (j = i - 6; j <= i; j++) { if (!(af && days[j].day >= af)) return null; s += days[j].dau; }
      return Math.round(s / 7 * 10) / 10;
    });
  }
  return days.map(function (d) {
    if (sp.act && !(af && d.day >= af)) return null;
    if (sp.k === 'st') return d.mau30 > 0 ? Math.round(d.dau / d.mau30 * 1000) / 10 : null;
    return d[sp.k];
  });
}
function seriesFor(E) {
  var m = E.metric, day = E.group === 'day', sfx = day ? '' : ' (average per day)';
  if (m === 'growth') return [{ k: 'accounts', name: 'Total accounts', agg: 'last' }];
  if (m === 'new') return [{ k: 'newAccounts', name: 'New accounts', agg: 'sum', cum: true }];
  if (m === 'signins') {
    if (E.split) return [{ k: 'returningSignIns', name: 'Returning people', agg: 'sum', act: true, stack: true, c: 1 }, { k: 'firstSignIns', name: 'First sign-in of a new account', agg: 'sum', act: true, stack: true, c: 2 }];
    return [{ k: 'signIns', name: 'Sign-ins', agg: 'sum', act: true, cum: true }, { k: 'people', name: 'Different people' + sfx, agg: 'avg', act: true, two: true, c: 2 }];
  }
  if (m === 'dau') return [{ k: 'dau', name: 'Daily active' + sfx, agg: 'avg', act: true }].concat(day ? [{ k: 'ma7', name: '7-day average', agg: 'avg', act: true, two: true, c: 2 }] : []);
  return [{ k: 'st', name: 'Stickiness' + (day ? '' : ' (average)'), agg: 'avg', act: true, f: 'p' }];
}
function buildVM(G, E) {
  var D = G.days, B = buckets(D, E.group, D[D.length - 1].day), S = seriesFor(E);
  if (E.cum) S = S.filter(function (s) { return !s.two; });
  S.forEach(function (s) {
    s.day = dayVals(D, G.activityFrom, s);
    s.vals = B.map(function (b) { return agg(s.day, b.idx, s.agg); });
    if (E.cmp) { s.pday = dayVals(G.prev.days, G.activityFrom, s); s.prev = B.map(function (b) { return agg(s.pday, b.idx, s.agg); }); }
    if (E.cum && s.cum) { s.vals = cumul(s.vals); if (s.prev) s.prev = cumul(s.prev); s.agg = 'last'; s.name = 'Running total of ' + s.name.toLowerCase(); }
  });
  return { metric: E.metric, B: B, S: S, extra: [] };
}
function buildRet(G, E) {
  var C = G.retention.cohorts, B = buckets(C, E.group, G.to);
  B.forEach(function (b) {
    var r = { j: 0, a1: 0, m1: 0, a7: 0, m7: 0 };
    b.idx.forEach(function (i) { var c = C[i]; r.j += c.size; if (c.d1Measurable) { r.m1 += c.size; r.a1 += c.d1Returned; } if (c.d7Measurable) { r.m7 += c.size; r.a7 += c.d7Returned; } });
    b.r = r;
  });
  var d1 = G.retention.d1, d7 = G.retention.d7;
  return { metric: 'ret', B: B, fixed: true,
    S: [{ name: 'Came back the next day (D1)', f: 'p', c: 1, vals: B.map(function (b) { return b.r.m1 ? b.r.a1 / b.r.m1 * 100 : null; }), tot: d1.measured ? ['All', d1.returned / d1.measured * 100] : null },
      { name: 'Came back within 7 days (D7)', f: 'p', c: 2, two: true, vals: B.map(function (b) { return b.r.m7 ? b.r.a7 / b.r.m7 * 100 : null; }), tot: d7.measured ? ['All', d7.returned / d7.measured * 100] : null }],
    extra: [{ name: 'Accounts joined', vals: B.map(function (b) { return b.r.j; }), how: 'sum' }] };
}
function chartEmpty(title, text) {
  var bars = [18, 32, 24, 42, 30].map(function (v, i) { return S('rect', { x: 44 + i * 24, y: 104 - v, width: 14, height: v, rx: 5, class: 'il-a' }); });
  var il = S('svg', { viewBox: '0 0 200 130', width: 200, height: 130, 'aria-hidden': 'true', focusable: 'false' }, [S('line', { x1: 28, x2: 172, y1: 106, y2: 106, class: 'grid-l' })].concat(bars, [S('path', { d: 'M150 30v12M144 36h12', class: 'il-p' }), S('path', { d: 'M34 44v8M30 48h8', class: 'il-p' })]));
  return h('div', { class: 'empty', style: 'padding:24px 8px' }, [il, h('h2', null, title), h('p', null, text)]);
}

/* ---- the chart (one svg, one tab stop; arrow keys move between periods) ---- */
function chartInst(box, getVM, getH, getType) {
  var tip = h('div', { class: 'tip', 'aria-hidden': 'true' }), live = h('p', { class: 'sr', 'aria-live': 'polite' });
  function draw(anim) {
    var vm = getVM(), type = getType(), n = vm.B.length, i;
    clear(box); if (!n) return;
    var w = Math.max(280, box.clientWidth || 600), H = getH(), S0 = vm.S[0], stack = !!S0.stack, pct = S0.f === 'p', bars = type === 'bars' || stack;
    var hi = 0, lo = Infinity;
    vm.S.forEach(function (s) { s.vals.concat(s.prev || []).forEach(function (v) { if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }); });
    if (stack) { hi = 0; for (i = 0; i < n; i++) { var t = 0; vm.S.forEach(function (s) { t += s.vals[i] || 0; }); hi = Math.max(hi, t); } }
    var base = vm.metric === 'growth' && type === 'line' && lo < Infinity && lo > hi * 0.5 ? lo : 0;
    var ticks = vm.fixed ? [0, 25, 50, 75, 100] : niceTicks(base, Math.max(hi, base + (pct ? 20 : 4)));
    var yl = function (v) { return pct ? v + '%' : v >= 10000 ? (Math.round(v / 100) / 10) + 'k' : num(v); };
    var ymin = ticks[0], ymax = ticks[ticks.length - 1], pl = Math.max(30, 14 + 6.8 * yl(ymax).length), pr = 8, pt = 14, pb = 34, ih = H - pt - pb, step = (w - pl - pr) / n, b0 = pt + ih;
    var X = function (k) { return pl + step * (k + 0.5); }, Y = function (v) { return b0 - (v - ymin) / (ymax - ymin) * ih; };
    var svg = S('svg', { class: 'gsvg' + (anim ? ' anim' : ''), viewBox: '0 0 ' + w + ' ' + H, width: w, height: H, tabindex: '0', role: 'img', 'aria-label': vm.aria });
    ticks.forEach(function (v) { var y = Y(v); svg.appendChild(S('line', { x1: pl, x2: w - pr, y1: y, y2: y, class: 'grid-l' })); svg.appendChild(S('text', { x: pl - 8, y: y + 4, 'text-anchor': 'end', class: 'ax num' }, yl(v))); });
    var act = S('g'); svg.appendChild(act);
    var f1 = function (v) { return v.toFixed(1); };
    function bar(x, yb, v, bwd, cls, flat, light) {
      if (v == null || v <= 0) return 0;
      var hg = Math.max(3, v / (ymax - ymin) * ih), r = flat ? 0 : Math.min(6, bwd * 0.3, hg), y = yb - hg, x2 = x + bwd;
      svg.appendChild(S('path', { class: cls + (light ? ' lt' : ''), d: r ? 'M' + f1(x) + ' ' + f1(yb) + 'V' + f1(y + r) + 'Q' + f1(x) + ' ' + f1(y) + ' ' + f1(x + r) + ' ' + f1(y) + 'H' + f1(x2 - r) + 'Q' + f1(x2) + ' ' + f1(y) + ' ' + f1(x2) + ' ' + f1(y + r) + 'V' + f1(yb) + 'Z' : 'M' + f1(x) + ' ' + f1(yb) + 'V' + f1(y) + 'H' + f1(x2) + 'V' + f1(yb) + 'Z' }));
      return hg;
    }
    function runs(vals) {
      var out = [], cur = null;
      vals.forEach(function (v, k) { if (v == null) { cur = null; return; } if (!cur) { cur = []; out.push(cur); } cur.push([X(k), Y(v), k]); });
      return out;
    }
    function line(vals, cls, area, dots) {
      runs(vals).forEach(function (r) {
        var d = smooth(r);
        if (area && r.length > 1) svg.appendChild(S('path', { class: 'ar1', d: d + 'L' + f1(r[r.length - 1][0]) + ' ' + f1(b0) + 'L' + f1(r[0][0]) + ' ' + f1(b0) + 'Z' }));
        svg.appendChild(S('path', { class: cls, d: d }));
        if (dots || r.length === 1) r.forEach(function (p) { svg.appendChild(S('circle', { class: 'dt' + cls.charAt(2) + (vm.B[p[2]].light ? ' hl' : ''), cx: p[0], cy: p[1], r: 3.5 })); });
      });
    }
    var bw1 = Math.min(34, Math.max(2, step * 0.62)), pw = Math.min(46, Math.max(4, step * 0.82)), bwc = (pw - 1) / 2, cmp = !!S0.prev, dots = n <= 31;
    if (bars) {
      for (i = 0; i < n; i++) {
        var bk = vm.B[i], cx = X(i), lt = bk.light;
        if (stack) { var ha = bar(cx - bw1 / 2, b0, S0.vals[i], bw1, 'bar1', vm.S[1].vals[i] > 0, lt); bar(cx - bw1 / 2, b0 - ha, vm.S[1].vals[i], bw1, 'bar2', false, lt); }
        else if (cmp) { bar(cx - pw / 2, b0, S0.prev[i], bwc, 'bar1 pv', false, false); bar(cx + 0.5, b0, S0.vals[i], bwc, 'bar1', false, lt); }
        else bar(cx - bw1 / 2, b0, S0.vals[i], bw1, 'bar' + (S0.c || 1), false, lt);
      }
    } else if (S0.prev) line(S0.prev, 'ln1 pv', false, false);
    if (!bars) line(S0.vals, 'ln' + (S0.c || 1), type === 'area', dots);
    vm.S.forEach(function (s, si) { if (si && !stack) line(s.vals, 'ln' + (s.c || 2), false, dots); });
    var lab = function (k, anchor) { svg.appendChild(S('text', { x: anchor === 'start' ? pl : anchor === 'end' ? w - pr : X(k), y: H - 10, 'text-anchor': anchor, class: 'ax num' + (k === n - 1 ? ' today' : '') }, k === n - 1 ? vm.B[k].now : vm.B[k].short)); };
    if (n === 1) lab(0, 'middle'); else if (n === 2) { lab(0, 'start'); lab(1, 'end'); } else { lab(0, 'start'); lab((n - 1) >> 1, 'middle'); lab(n - 1, 'end'); }
    svg.appendChild(S('line', { x1: X(n - 1), x2: X(n - 1), y1: b0, y2: b0 + 5, class: 'tick-t' }));
    var ai = -1;
    function setActive(k) {
      ai = k; clear(act);
      if (k < 0) { tip.classList.remove('on'); return; }
      var bk = vm.B[k], cx = X(k), say = [bk.long + (bk.tag ? ', ' + bk.tag : '')];
      act.appendChild(S('rect', { class: 'band', x: cx - step / 2, y: pt, width: step, height: ih, rx: 4 }));
      clear(tip); tip.appendChild(h('b', null, bk.long + (bk.tag ? ' (' + bk.tag + ')' : '')));
      vm.S.forEach(function (s, si) {
        var v = s.vals[k], asLine = !stack && (si > 0 || type !== 'bars');
        if (asLine && v != null) act.appendChild(S('circle', { class: 'dt' + (s.c || 1) + ' big', cx: cx, cy: Y(v), r: 5.5 }));
        tip.appendChild(h('span', { class: 'tr' }, [h('i', { class: 'sw c' + (s.c || 1) + (asLine ? ' ln' : '') }), s.name + ': ', h('span', { class: 'tv num' }, v == null ? 'no data' : fval(v, s.f))]));
        say.push(s.name + ' ' + (v == null ? 'no data' : fval(v, s.f)));
        if (s.prev) { tip.appendChild(h('span', { class: 'tr' }, [h('i', { class: 'sw pv' }), 'Previous period: ', h('span', { class: 'tv num' }, s.prev[k] == null ? 'no data' : fval(s.prev[k], s.f))])); say.push('previous period ' + (s.prev[k] == null ? 'no data' : fval(s.prev[k], s.f))); }
      });
      if (stack) { var tt = (vm.S[0].vals[k] || 0) + (vm.S[1].vals[k] || 0); tip.appendChild(h('span', { class: 'tr' }, ['All sign-ins: ', h('span', { class: 'tv num' }, fnum(tt))])); say.push('all sign-ins ' + tt); }
      if (bk.r) { var t2 = 'Joined: ' + bk.r.j + (bk.r.m1 ? ' · D1: ' + bk.r.a1 + ' of ' + bk.r.m1 : '') + (bk.r.m7 ? ' · D7: ' + bk.r.a7 + ' of ' + bk.r.m7 : ''); tip.appendChild(h('span', { class: 'tr num' }, t2)); say.push(t2); }
      tip.classList.add('on'); var tw = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(w - tw, cx - tw / 2)) + 'px';
      live.textContent = say.join('. ');
    }
    function idxAt(x0) { var r = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor(((x0 - r.left) * (w / (r.width || w)) - pl) / step))); }
    svg.addEventListener('pointermove', function (e) { setActive(idxAt(e.clientX)); });
    svg.addEventListener('pointerdown', function (e) { setActive(idxAt(e.clientX)); });
    svg.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'touch' && document.activeElement !== svg) setActive(-1); });
    svg.addEventListener('focus', function () { if (ai < 0) setActive(n - 1); });
    svg.addEventListener('blur', function () { setActive(-1); });
    svg.addEventListener('keydown', function (e) {
      var k = e.key, to = k === 'ArrowLeft' ? (ai < 0 ? n - 1 : Math.max(0, ai - 1)) : k === 'ArrowRight' ? (ai < 0 ? n - 1 : Math.min(n - 1, ai + 1)) : k === 'Home' ? 0 : k === 'End' ? n - 1 : k === 'Escape' ? -1 : null;
      if (to === null || (k === 'Escape' && ai < 0)) return; e.preventDefault(); if (k === 'Escape') e.stopPropagation(); setActive(to);
    });
    box.appendChild(svg); box.appendChild(tip); box.appendChild(live);
  }
  return { draw: draw };
}

/* ---- table view and the hidden table for screen readers ---- */
function tableCols(vm) {
  var cols = [{ name: 'Period', get: function (i) { return i; }, show: function (i) { var b = vm.B[i]; return b.long + (b.tag ? ' (' + b.tag + ')' : ''); } }];
  vm.S.forEach(function (s) {
    cols.push({ name: s.name + (s.f === 'p' ? ' (%)' : ''), s: s, vals: s.vals, f: s.f, get: function (i) { return s.vals[i]; }, show: function (i) { return fval(s.vals[i], s.f); } });
    if (s.prev) cols.push({ name: 'Previous period', vals: s.prev, f: s.f, how: s.agg, get: function (i) { return s.prev[i]; }, show: function (i) { return fval(s.prev[i], s.f); } });
  });
  (vm.extra || []).forEach(function (x) { cols.push({ name: x.name, vals: x.vals, how: x.how, get: function (i) { return x.vals[i]; }, show: function (i) { return fnum(x.vals[i]); } }); });
  return cols;
}
function colTotal(c) {
  if (!c.vals) return null;
  if (c.s && c.s.tot) return c.s.tot;
  var v = c.vals.filter(nn), how = c.how || (c.s && c.s.agg);
  if (!v.length) return null;
  if (how === 'sum') return ['Total', v.reduce(function (a, b) { return a + b; }, 0)];
  if (how === 'last') return ['Now', v[v.length - 1]];
  return ['Average', v.reduce(function (a, b) { return a + b; }, 0) / v.length];
}
function tableInto(box, vm, ts) {
  var cols = tableCols(vm), n = vm.B.length, order = [], i;
  for (i = 0; i < n; i++) order.push(i);
  var cur = cols[ts.c] || cols[0];
  order.sort(function (a, b) { var x = cur.get(a), y = cur.get(b); x = x == null ? -1 : x; y = y == null ? -1 : y; return (x - y) * ts.d; });
  function sortBy(c) { ts.d = ts.c === c ? -ts.d : -1; ts.c = c; tableInto(box, vm, ts); var bt = box.querySelector('th[data-c="' + c + '"] button'); if (bt) bt.focus(); }
  var sel = h('select', { class: 'field srt only-m', 'aria-label': 'Sort the cards by', onchange: function () { var p = sel.value.split(':'); ts.c = +p[0]; ts.d = +p[1]; tableInto(box, vm, ts); } });
  cols.forEach(function (c, ci) { [[-1, ci === 0 ? 'Newest first' : c.name + ': high to low'], [1, ci === 0 ? 'Oldest first' : c.name + ': low to high']].forEach(function (o) { sel.appendChild(h('option', { value: ci + ':' + o[0] }, o[1])); }); });
  sel.value = ts.c + ':' + ts.d;
  var head = h('tr', null, cols.map(function (c, ci) {
    var th = h('th', { scope: 'col', 'data-c': ci, class: ci ? 'nv' : '' }, h('button', { type: 'button', onclick: function () { sortBy(ci); } }, [c.name, ts.c === ci ? icon(ts.d < 0 ? 'down' : 'up', 14) : null]));
    if (ts.c === ci) th.setAttribute('aria-sort', ts.d < 0 ? 'descending' : 'ascending');
    return th;
  }));
  var body = h('tbody', null);
  body.appendChild(h('tr', { class: 'tot' }, cols.map(function (c, ci) {
    var t = ci ? colTotal(c) : null;
    return h('td', { 'data-l': c.name, class: ci ? 'nv num' : 'nm-c' }, ci === 0 ? 'Whole range' : t ? t[0] + ' ' + fval(t[1], c.f) : '–');
  })));
  order.forEach(function (k) { body.appendChild(h('tr', { class: vm.B[k].light ? 'lt' : '' }, cols.map(function (c, ci) { return h('td', { 'data-l': c.name, class: ci ? 'nv num' : 'nm-c' }, c.show(k)); }))); });
  clear(box); box.appendChild(sel);
  box.appendChild(h('div', { class: 'gtw', tabindex: '0', role: 'region', 'aria-label': 'Table of the numbers' }, h('table', { class: 'tbl' }, [h('thead', null, head), body])));
}
function srTable(vm, caption) {
  var cols = tableCols(vm);
  return h('table', { class: 'sr' }, [h('caption', null, caption), h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { scope: 'col' }, c.name); }))),
    h('tbody', null, vm.B.map(function (b, k) { return h('tr', null, cols.map(function (c, ci) { return h(ci ? 'td' : 'th', ci ? null : { scope: 'row' }, c.show(k)); })); }))]);
}
/* ---- CSV: numbers only, built here from what is on the page; a cell that starts with = + - @ is made harmless ---- */
function csvCell(v) {
  var s = v == null ? '' : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csvText(vm) {
  var cols = tableCols(vm).slice(1), rows = [['Period start (India date)'].concat(cols.map(function (c) { return c.name; }), ['Period still in progress'])];
  vm.B.forEach(function (b, k) { rows.push([b.start].concat(cols.map(function (c) { var v = c.vals[k]; return v == null ? '' : Math.round(v * 10) / 10; }), [b.light ? 'yes' : 'no'])); });
  return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
}
function saveCsv(name, text) {
  var url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  var a = h('a', { href: url, download: name, style: 'display:none' }); document.body.appendChild(a); a.click();
  setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 4000);
}

/* ---- numbers for the three tiles, the compare line and the notes ---- */
function statsFor(G, E, vm) {
  var D = G.days, n = D.length, m = E.metric, af = G.activityFrom, T = [], notes = [], empty = null, cmp = null, dataDays = n, k = n > 1 ? n - 1 : n;
  var P = E.cmp ? G.prev.days : null, rec = D.filter(function (d) { return af && d.day >= af; }).length, ret = G.retention;
  function tile(l, v, s) { T.push({ l: l, v: v, s: s || '' }); }
  function best(vals, f) { var bi = -1; vals.forEach(function (v, i) { if (v != null && (bi < 0 || v > vals[bi])) bi = i; }); return bi < 0 ? ['–', ''] : [fval(vals[bi], f), dLong(D[bi].day)]; }
  function avgOf(vals) { var s = 0, c = 0, i; for (i = 0; i < vals.length - 1; i++) if (vals[i] != null) { s += vals[i]; c++; } if (!c && vals[vals.length - 1] != null) return { v: vals[vals.length - 1], tod: true }; return { v: c ? s / c : null, tod: false }; }
  function over(vals, how) { var s = 0, c = 0, i; for (i = 0; i < k && i < vals.length; i++) if (vals[i] != null) { s += vals[i]; c++; } return !c ? null : how === 'sum' ? s : s / c; }
  function compare(cv, pv, f, what, pts) {
    if (cv == null || pv == null) return;
    var d = pts ? (cv - pv >= 0 ? '+' : '-') + Math.abs(Math.round((cv - pv) * 10) / 10) + ' points' : pv === 0 ? (cv > 0 ? 'new' : 'no change') : (cv >= pv ? '+' : '-') + Math.abs(Math.round((cv - pv) / pv * 100)) + '%';
    cmp = { cls: cv > pv ? 'up' : cv < pv ? 'dn' : 'fl', text: (cv > pv ? '▲ ' : cv < pv ? '▼ ' : '= ') + d + ' vs the previous ' + E.range + ' days (' + what + ': ' + fval(cv, f) + ' now, ' + fval(pv, f) + ' before). Today is left out because it is not over yet.' };
  }
  var cum = function (key) { return D.map(function (d) { return d[key]; }); }, pcum = function (key) { return P ? P.map(function (d) { return d[key]; }) : null; };
  var tod = D[n - 1];
  if (m === 'growth' || m === 'new') {
    var nw = cum('newAccounts'), sum = nw.reduce(function (a, b) { return a + b; }, 0), start = D[0].accounts - D[0].newAccounts, fi = 0;
    if (!tod.accounts) empty = ['No data yet', 'Accounts will show up here as soon as people sign up.'];
    while (fi < n && !D[fi].accounts) fi++;
    dataDays = start > 0 ? n : n - fi;
    if (m === 'growth') {
      tile('Total accounts', fnum(tod.accounts), 'Accounts that still exist'); tile('New in range', '+' + fnum(sum), 'Last ' + E.range + ' days');
      tile('Growth', start > 0 ? '+' + (Math.round(sum / start * 1000) / 10) + '%' : '+' + fnum(sum), start > 0 ? 'From ' + fnum(start) + ' accounts' : 'A percentage needs accounts from before this range');
      notes.push('Counts accounts that still exist. An account that was deleted is not in this line.');
    } else { var b = best(nw, 'n'); tile('Today', fnum(tod.newAccounts), 'So far today'); tile('In this range', fnum(sum), 'Last ' + E.range + ' days'); tile('Best day', b[0], b[1]); }
    if (P) compare(over(nw, 'sum'), over(pcum('newAccounts'), 'sum'), 'n', 'new accounts');
  } else if (m === 'ret') {
    var dm = function (x) { return x.measured ? fval(x.returned / x.measured * 100, 'p') : '–'; }, sz = 0;
    ret.cohorts.forEach(function (c) { sz += c.size; });
    tile('Back the next day (D1)', dm(ret.d1), ret.d1.measured ? ret.d1.returned + ' of ' + ret.d1.measured + ' accounts' : 'Not measurable yet');
    tile('Back within 7 days (D7)', dm(ret.d7), ret.d7.measured ? ret.d7.returned + ' of ' + ret.d7.measured + ' accounts' : 'Not measurable yet');
    tile('Accounts joined', fnum(sz), 'In the last ' + E.range + ' days');
    if (!ret.d1.measured && !ret.d7.measured) empty = ['Not enough data yet', 'Check back in a week.'];
    dataDays = ret.cohorts.filter(function (c) { return c.d1Measurable && c.size; }).length;
    notes.push('Only accounts that are old enough are counted: D1 needs an account that is at least 2 days old, D7 at least 8 days old. Younger accounts are left out of that number.');
    if (af && af > G.from) notes.push('Activity has only been recorded since ' + dShort(af) + ', so accounts that joined before then cannot be measured.');
  } else {
    var key = m === 'signins' ? 'signIns' : m === 'dau' ? 'dau' : 'st', vals = dayVals(D, af, { k: key, act: true }), pv = P ? dayVals(P, af, { k: key, act: true }) : null, b2 = best(vals, m === 'stick' ? 'p' : 'n'), f = m === 'stick' ? 'p' : 'n', a = avgOf(vals);
    if (!rec) empty = ['No data yet', 'No activity has been recorded in this range yet.'];
    dataDays = rec;
    tile('Today', fval(vals[n - 1], f), 'So far today'); tile(m === 'stick' ? 'Average for the range' : 'Average per day', fval(a.v, f), a.tod ? 'Today so far' : 'Not counting today'); tile('Best day', b2[0], b2[1]);
    if (P) { if (m === 'signins') compare(over(vals, 'sum'), over(pv, 'sum'), f, 'sign-ins'); else compare(over(vals, 'avg'), over(pv, 'avg'), f, m === 'dau' ? 'average daily active' : 'average stickiness', m === 'stick'); }
    if (af && af > G.from) notes.push('Activity has been recorded since ' + dShort(af) + '. Earlier days are left empty, not shown as zero.');
    if (m === 'stick' && af && af > addDays(G.to, -29)) notes.push('We have less than 30 days of activity, so the monthly number is lower than the real one and stickiness looks higher than it is.');
  }
  if (E.group !== 'day' && vm.B.some(function (b) { return b.light; })) notes.push('The lighter ' + (E.group === 'week' ? 'week' : 'month') + ' is not finished or only partly in this range, so it is smaller than a full one.');
  if (E.cum) notes.push('Running total: each point adds the new numbers to everything before it in this range.');
  if (!empty && dataDays < 3) notes.push('More days will make this chart more useful.');
  return { tiles: T, notes: notes, empty: empty, cmp: cmp };
}

function growthCard() {
  var P = (function () {
    var p = {}; try { p = JSON.parse(sget('localStorage', CHN) || '{}') || {}; } catch (e) { p = {}; }
    return { metric: GMET.some(function (x) { return x.id === p.metric; }) ? p.metric : 'growth', range: [14, 30, 90].indexOf(p.range) >= 0 ? p.range : 14, group: ['day', 'week', 'month'].indexOf(p.group) >= 0 ? p.group : 'day',
      compare: p.compare === true, cum: p.cum === true, split: p.split === true, styles: p.styles && typeof p.styles === 'object' ? p.styles : {} };
  })();
  var G = null, seq = 0, loading = true, loadErr = false, cur = null, ts = { c: 0, d: -1 };
  function save() { sset('localStorage', CHN, JSON.stringify(P)); }
  function meta() { return GMET.filter(function (x) { return x.id === P.metric; })[0]; }
  function typeOf() { var t = P.styles[P.metric]; return GTYPES.some(function (x) { return x[0] === t; }) ? t : meta().def; }
  function eff() {
    var m = P.metric, R = P.range, E = { metric: m, range: R, type: typeOf(), group: P.group }, af = G && G.activityFrom;
    E.groupOk = { day: true, week: R >= 30, month: R >= 90 };
    if (!E.groupOk[E.group]) E.group = 'day';
    E.cmpWhy = m === 'ret' ? 'Retention cannot be compared with an earlier period.' : R * 2 > 90 ? 'We keep 90 days of history, so an earlier ' + R + ' days is not available.'
      : (m !== 'growth' && m !== 'new' && G && !(af && af <= addDays(G.from, -Math.ceil(R / 2)))) ? 'Activity was only recorded since ' + (af ? dShort(af) : 'recently') + ', so there is no earlier period to compare with.' : '';
    E.cmp = P.compare && !E.cmpWhy && !!G && !!G.prev;
    E.split = P.split && m === 'signins'; E.cum = P.cum && (m === 'new' || m === 'signins') && !E.split;
    return E;
  }
  /* ---- controls (built once) ---- */
  var rangeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Range' }, [14, 30, 90].map(function (R) {
    return h('button', { type: 'button', 'data-r': R, 'aria-pressed': 'false', onclick: function () { P.range = R; save(); load(true); } }, R + ' days');
  }));
  var tabs = h('div', { class: 'gtabs', role: 'tablist', 'aria-label': 'What to show' }, GMET.map(function (x) {
    return h('button', { type: 'button', role: 'tab', id: 'gt-' + x.id, 'data-m': x.id, 'aria-controls': 'gp', 'aria-selected': 'false', tabindex: '-1', onclick: function () { pickMetric(x.id); } }, x.label);
  }));
  tabs.addEventListener('keydown', function (e) {
    var i = GMET.map(function (x) { return x.id; }).indexOf(P.metric), to = e.key === 'ArrowRight' ? (i + 1) % GMET.length : e.key === 'ArrowLeft' ? (i + GMET.length - 1) % GMET.length : e.key === 'Home' ? 0 : e.key === 'End' ? GMET.length - 1 : -1;
    if (to < 0) return; e.preventDefault(); pickMetric(GMET[to].id); $('#gt-' + GMET[to].id).focus();
  });
  var typeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Chart type' }, GTYPES.map(function (t) {
    return h('button', { type: 'button', 'data-t': t[0], 'aria-pressed': 'false', onclick: function () { P.styles[P.metric] = t[0]; if (P.split && (t[0] === 'line' || t[0] === 'area')) P.split = false; save(); render(true); } }, t[1]);
  }));
  var vbadge = h('span', { class: 'vb', hidden: true }), viewBtn = h('button', { type: 'button', class: 'btn sm', 'aria-expanded': 'false', 'aria-controls': 'gopt', onclick: function () { var o = optBox.hidden; optBox.hidden = !o; viewBtn.setAttribute('aria-expanded', String(o)); } }, [icon('sliders', 16), 'View', vbadge]);
  var expBtn = h('button', { type: 'button', class: 'btn sm', 'aria-label': 'Open the chart full screen', onclick: openFull }, [icon('expand', 16), h('span', { class: 'lbl' }, 'Full screen')]);
  var csvBtn = h('button', { type: 'button', class: 'btn sm', 'aria-label': 'Download CSV', onclick: function () { if (!cur) return; var nm = 'bolo-growth-' + P.metric + '-' + P.range + 'd.csv'; saveCsv(nm, csvText(cur.vm)); toast('Saved ' + nm); } }, [icon('download', 16), h('span', { class: 'lbl' }, 'Download CSV')]);
  var groupSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Group by' }, [['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(function (g) {
    return h('button', { type: 'button', 'data-g': g[0], 'aria-pressed': 'false', onclick: function () { if (this.getAttribute('aria-disabled') === 'true') return; P.group = g[0]; save(); render(true); } }, g[1]);
  }));
  var groupHint = h('span', { class: 'hint', id: 'gh-g' });
  function toggle(id, label, fn) { return [h('button', { type: 'button', class: 'tg', id: 'tg-' + id, 'aria-pressed': 'false', 'aria-describedby': 'gh-' + id, onclick: function () { if (this.getAttribute('aria-disabled') === 'true') return; fn(); } }, label), h('span', { class: 'hint', id: 'gh-' + id })]; }
  var tgCmp = toggle('cmp', 'Compare with the previous period', function () { P.compare = !P.compare; save(); if (P.compare && needFetch()) load(true); else render(true); });
  var tgCum = toggle('cum', 'Running total', function () { P.cum = !P.cum; if (P.cum) P.split = false; save(); render(true); });
  var tgSplit = toggle('split', 'Split: new vs returning', function () { P.split = !P.split; if (P.split) { P.cum = false; if (typeOf() !== 'bars' && typeOf() !== 'table') P.styles[P.metric] = 'bars'; } save(); render(true); });
  var optBox = h('div', { class: 'gopt', id: 'gopt', hidden: true, role: 'group', 'aria-label': 'View options' }, [
    h('div', { class: 'g' }, [h('span', { class: 'l' }, 'Group by'), groupSeg, groupHint]), h('div', { class: 'g' }, [h('span', { class: 'l' }, 'Compare'), tgCmp]),
    h('div', { class: 'g' }, [h('span', { class: 'l' }, 'Adding up'), tgCum]), h('div', { class: 'g' }, [h('span', { class: 'l' }, 'Sign-ins'), tgSplit])]);
  var h2 = h('h2', { id: 'h-ch' }, 'App growth'), subEl = h('p', { class: 'sub' }), statsEl = h('div', { class: 'gst', role: 'group', 'aria-label': 'Summary' }), cmpEl = h('p', { class: 'cmp' }), legendEl = h('div', { class: 'glegend' });
  var chartBox = h('div', { class: 'chartwrap' }), tableBox = h('div'), emptyBox2 = h('div'), notesEl = h('div'), srEl = h('p', { class: 'sr', role: 'status' }), srTab = h('div');
  var panel = h('div', { id: 'gp', role: 'tabpanel', 'aria-labelledby': 'gt-growth' }, [statsEl, cmpEl, legendEl, emptyBox2, chartBox, tableBox, notesEl, srEl, srTab]);
  var el = h('section', { class: 'card gr', 'aria-labelledby': 'h-ch' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h2, subEl]), rangeSeg]), tabs,
    h('div', { class: 'gtools' }, [typeSeg, viewBtn, h('span', { class: 'sp' }), expBtn, csvBtn]), optBox, panel]);
  var inst = chartInst(chartBox, function () { return cur.vm; }, function () { return window.innerWidth < 560 ? 230 : 270; }, function () { return cur.E.type; });
  function pickMetric(id) { P.metric = id; save(); if (needFetch()) load(true); else render(true); }
  function needFetch() { return !G || G.days.length !== P.range || (P.compare && P.metric !== 'ret' && P.range * 2 <= 90 && G.prev === undefined); }
  function load(anim) {
    var my = ++seq, R = P.range, want = P.compare && P.metric !== 'ret' && R * 2 <= 90;
    loading = true; if (G && G.days.length !== R) G = null; if (!G) render(false);
    return call('/api/admin/growth?days=' + R + (want ? '&compare=1' : '')).then(function (r) {
      if (my !== seq) return;
      if (r.status === 200 && r.json && Array.isArray(r.json.days) && r.json.days.length) { G = r.json; loadErr = false; } else loadErr = true;
    }).catch(function (e) { if (my === seq && !(e && e.handled)) loadErr = true; }).then(function () { if (my !== seq) return; loading = false; render(anim); });
  }
  function setTog(t, on, why) {
    var b = t[0], hint = t[1];
    b.setAttribute('aria-pressed', String(on && !why)); if (why) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    b.title = why || ''; hint.textContent = why || ''; hint.hidden = !why;
  }
  function render(anim) {
    var E = eff(), mt = meta(), i;
    [].forEach.call(rangeSeg.children, function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-r') === P.range)); });
    [].forEach.call(tabs.children, function (b) { var on = b.getAttribute('data-m') === P.metric; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    panel.setAttribute('aria-labelledby', 'gt-' + P.metric);
    [].forEach.call(typeSeg.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-t') === E.type)); });
    [].forEach.call(groupSeg.children, function (b) { var g = b.getAttribute('data-g'); b.setAttribute('aria-pressed', String(g === E.group)); if (E.groupOk[g]) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); b.title = E.groupOk[g] ? '' : (g === 'week' ? 'Weeks need a range of 30 days or more.' : 'Months need the 90-day range.'); });
    groupHint.textContent = E.groupOk.week ? '' : 'Week needs 30 days, Month needs 90 days.'; groupHint.hidden = !groupHint.textContent;
    setTog(tgCmp, P.compare, E.cmpWhy);
    setTog(tgCum, E.cum, (P.metric === 'new' || P.metric === 'signins') ? '' : 'Only for New accounts and Sign-ins.');
    setTog(tgSplit, E.split, P.metric === 'signins' ? '' : 'Only for Sign-ins.');
    var cnt = (E.group !== 'day' ? 1 : 0) + (E.cmp ? 1 : 0) + (E.cum ? 1 : 0) + (E.split ? 1 : 0); vbadge.textContent = String(cnt); vbadge.hidden = !cnt;
    h2.textContent = 'App growth'; subEl.textContent = mt.sub;
    clear(statsEl); clear(legendEl); clear(notesEl); clear(srTab); clear(emptyBox2); cmpEl.textContent = ''; cmpEl.hidden = true; srEl.textContent = '';
    clear(chartBox); clear(tableBox); chartBox.hidden = true; tableBox.hidden = true;
    if (!G) {
      emptyBox2.appendChild(loadErr ? h('div', { class: 'empty', style: 'padding:24px 8px' }, [h('p', null, 'The growth numbers could not be loaded.'), h('button', { type: 'button', class: 'btn sm', onclick: function () { loadErr = false; load(true); } }, 'Try again')]) : h('p', { class: 'mut', style: 'padding:24px 8px' }, loading ? 'Loading the growth numbers…' : ''));
      cur = null; return;
    }
    var vm = E.metric === 'ret' ? buildRet(G, E) : buildVM(G, E), st = statsFor(G, E, vm);
    var label = mt.label + ', last ' + E.range + ' days' + (E.group !== 'day' ? ', by ' + E.group : '');
    vm.aria = 'Chart: ' + label + '. Use the left and right arrow keys to read each ' + (E.group === 'day' ? 'day' : E.group) + '.';
    cur = { E: E, vm: vm, st: st, label: label };
    st.tiles.forEach(function (t) { statsEl.appendChild(h('div', { class: 'gt' }, [h('div', { class: 'l' }, t.l), h('div', { class: 'v num' }, t.v), h('div', { class: 's' }, t.s)])); });
    if (st.cmp) { cmpEl.className = 'cmp ' + st.cmp.cls; cmpEl.textContent = st.cmp.text; cmpEl.hidden = false; }
    srEl.textContent = label + '. ' + st.tiles.map(function (t) { return t.l + ': ' + t.v + (t.s ? ' (' + t.s + ')' : ''); }).join('. ') + '.' + (st.cmp ? ' ' + st.cmp.text : '') + (st.empty ? ' ' + st.empty[0] + '. ' + st.empty[1] : '');
    st.notes.forEach(function (t) { notesEl.appendChild(h('p', { class: 'fnote' }, t)); });
    var csvOff = !!st.empty; csvBtn.disabled = csvOff; expBtn.disabled = csvOff;
    if (st.empty) { emptyBox2.appendChild(chartEmpty(st.empty[0], st.empty[1])); return; }
    var entries = vm.S.map(function (s, si) { return [s.name, s.c || 1, s.two || (si === 0 && E.type !== 'bars' && !s.stack)]; });
    if (vm.S[0].prev) entries.push(['Previous period', 0, false]);
    if (entries.length > 1) entries.forEach(function (e) { legendEl.appendChild(h('span', null, [h('i', { class: 'sw ' + (e[1] ? 'c' + e[1] : 'pv') + (e[2] && e[1] ? ' ln' : '') }), e[0]])); });
    if (E.type === 'table') { tableBox.hidden = false; tableInto(tableBox, vm, ts); }
    else { chartBox.hidden = false; inst.draw(anim); srTab.appendChild(srTable(vm, label)); }
  }
  /* ---- full screen: the same numbers in a big dialog; Esc closes, focus stays inside ---- */
  function openFull() {
    if (!cur) return;
    var vm = cur.vm, E = cur.E, cbox = h('div', { class: 'chartwrap fsbox' }), leg = legendEl.cloneNode(true), ftx = { c: 0, d: -1 }, L;
    var fi = chartInst(cbox, function () { return vm; }, function () { return Math.max(200, Math.min(640, (cbox.clientHeight || 340) - 6)); }, function () { return E.type; });
    function paint() { if (E.type === 'table') tableInto(cbox, vm, ftx); else fi.draw(false); }
    var rs = debounce(function () { if (E.type !== 'table') paint(); }, 150);
    window.addEventListener('resize', rs);
    L = openLayer('dialog fs', 'fsT', h('div', { class: 'fs' }, [h('div', { class: 'fsh' }, [h('h2', { id: 'fsT' }, 'App growth: ' + cur.label), h('button', { type: 'button', class: 'btn icon', 'data-autofocus': '', 'aria-label': 'Close full screen', onclick: function () { L.close(); } }, icon('x', 18))]), leg, cbox]), function () { window.removeEventListener('resize', rs); });
    setTimeout(paint, 80);
  }
  var onResize = debounce(function () { if (cur && cur.E.type !== 'table' && chartBox.clientWidth && Math.abs(chartBox.clientWidth - (chartBox.firstChild ? +chartBox.firstChild.getAttribute('width') : 0)) > 4) inst.draw(false); }, 150);
  window.addEventListener('resize', onResize);
  render(false);
  return { el: el, refresh: function () { return load(false); }, destroy: function () { window.removeEventListener('resize', onResize); } };
}

/* ---------- Plans & revenue (Part 1 Paisa): GET /api/admin/billing, POST /api/admin/plan. Revenue is an ESTIMATE from our price table, before Google's fee ---------- */
function billingCard() {
  var el = h('section', { class: 'card', style: 'margin:18px 0', 'aria-labelledby': 'h-bl', id: 'billcard' });
  var rs = function (n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); };
  var code = function (t) { return h('code', null, t); };
  function stat(label, value, sub) { return h('div', null, [h('span', null, label), h('b', { class: 'num' }, value), h('span', null, sub)]); }
  function tenDigits(v) { var d = String(v || '').replace(/\D/g, ''); if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2); if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1); return /^[6-9]\d{9}$/.test(d) ? d : ''; }
  function mask10(d) { return d.slice(0, 2) + 'xxxx' + d.slice(-4); }
  var PN = { pro: 'Pro', family: 'Family', free: 'Free' };
  function draw(b) {
    clear(el);
    el.appendChild(h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-bl' }, 'Plans & revenue'), h('p', { class: 'sub' }, 'Revenue is an estimate, before Google’s fee. Not a bill.')]),
      b ? h('span', { class: 'badge ' + (b.plansOn ? 'ok' : 'mute'), 'data-bill': 'plans' }, b.plansOn ? 'Plans: on' : 'Plans: off') : null,
      b ? h('span', { class: 'badge ' + (b.playReady ? 'ok' : 'warn'), 'data-bill': 'play' }, b.playReady ? 'Google Play: ready' : 'Google Play: not ready') : null]));
    if (!b) { el.appendChild(h('p', { class: 'mut' }, 'The plan numbers could not be loaded.')); return; }
    if (!b.plansOn) el.appendChild(h('p', { class: 'mut', style: 'font-size:13px' }, ['Plans are off: everyone gets the Pro limits. To switch them on, set ', code('PLANS_ON=1'), ' in .env and restart.']));
    else if (!b.playReady) el.appendChild(h('div', { class: 'fix callout warn' }, ['How to fix: set ', code('PLAY_PACKAGE_NAME'), ' and ', code('PLAY_SERVICE_ACCOUNT_FILE'), ' in .env (see .env.example). Until then nothing can be bought.']));
    var R = b.revenue || {};
    el.appendChild(h('div', { class: 'astats', 'data-bill': 'numbers' }, [
      stat('Pro now', num(b.active.pro), 'Active Pro plans'), stat('Family now', num(b.active.family), 'Active Family plans'),
      stat('This month', '≈ ' + rs(R.monthInr), 'estimate, before Google’s fee'), stat('Last 30 days', '≈ ' + rs(R.last30Inr), 'estimate, before Google’s fee'),
      stat('Total', '≈ ' + rs(R.totalInr), num(R.orders) + (R.orders === 1 ? ' order' : ' orders'))]));
    el.appendChild(h('h3', { class: 'sec' }, 'Recent orders'));
    var list = h('div', { class: 'rows' });
    if (!b.recent.length) list.appendChild(h('p', { class: 'mut', style: 'padding:10px' }, 'No orders yet.'));
    b.recent.forEach(function (o) {
      list.appendChild(h('div', { class: 'row' }, [h('div', { class: 'grow' }, [h('div', { class: 't' }, (PN[o.plan] || o.plan) + ' · ' + (o.basePlan === 'yearly' ? 'yearly' : 'monthly')),
        h('div', { class: 'm num' }, dt(o.at) + ' · account ' + String(o.who || '').slice(0, 8))]), h('span', { class: 'badge mute num' }, '≈ ' + rs(o.priceInr))]));
    });
    el.appendChild(list);
    var mob = h('input', { class: 'field', id: 'billmob', type: 'tel', inputmode: 'numeric', autocomplete: 'off', maxlength: 14, placeholder: '10-digit mobile number', style: 'max-width:220px' });
    var sel = h('select', { class: 'field', id: 'billplan', 'aria-label': 'Plan', style: 'max-width:150px' }, [h('option', { value: 'pro' }, 'Pro'), h('option', { value: 'family' }, 'Family'), h('option', { value: 'free' }, 'Free (take back)')]);
    var days = h('input', { class: 'field', id: 'billdays', type: 'number', min: 1, max: 3650, value: 30, 'aria-label': 'Days', style: 'max-width:110px' });
    var err = h('p', { role: 'alert', style: 'font-size:13px;margin-top:6px;color:var(--bad)' });
    var go = h('button', { class: 'btn', type: 'submit' }, 'Save plan');
    var form = h('form', { novalidate: true, 'data-bill': 'grant', onsubmit: function (e) {
      e.preventDefault(); err.textContent = '';
      var d = tenDigits(mob.value), plan = sel.value, n = parseInt(days.value, 10);
      if (!d) { err.textContent = 'Enter a 10-digit mobile number.'; mob.focus(); return; }
      if (plan !== 'free' && !(n >= 1 && n <= 3650)) { err.textContent = 'Days must be 1 to 3650.'; days.focus(); return; }
      var m = mask10(d), free = plan === 'free';
      confirmBox(free ? 'Take back the free gift for ' + m + '?' : 'Give ' + m + ' ' + PN[plan] + ' for ' + n + ' days?', free ? 'A plan you gave is removed. A Google Play subscription is never touched. This is written to the audit log.' : 'They get the ' + PN[plan] + ' limits at once, with no payment. This is written to the audit log.', free ? 'Take back' : 'Give plan', free).then(function (yes) {
        if (!yes) return;
        go.disabled = true; go.classList.add('busy');
        call('/api/admin/plan', free ? { mobile: d, plan: plan } : { mobile: d, plan: plan, days: n }).then(function (r) {
          if (r.status === 200) { mob.value = ''; toast(free ? 'Plan taken back for ' + m + '. Now: ' + (PN[r.json.plan] || r.json.plan) + '.' : PN[plan] + ' given to ' + m + ' until ' + dt(r.json.until) + '.'); return refresh(); }
          err.textContent = r.json.error === 'NO_USER' ? 'No account has that number.' : r.json.error === 'PLAY_ACTIVE' ? 'This account pays through Google Play now. Nothing was changed.' : r.status === 400 ? 'Check the number, plan and days.' : 'That did not work. Try again.';
        }, failed()).then(function () { go.classList.remove('busy'); go.disabled = false; });
      });
    } }, [h('label', { class: 'lbl', for: 'billmob' }, 'Give a plan (no payment)'), h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, [mob, sel, days, go]), err]);
    el.appendChild(h('h3', { class: 'sec', style: 'margin-top:14px' }, 'Give or take back a plan'));
    el.appendChild(form);
  }
  function refresh() { return call('/api/admin/billing').then(function (r) { draw(r.status === 200 ? r.json : null); }, function (e) { if (e && e.handled) throw e; draw(null); }); }
  return { el: el, refresh: refresh };
}

function pageOverview(root) {
  var greet = h('p', { class: 'greet' }, greeting() + '. Here is how Bolo is doing.');
  var kpis = h('div', { class: 'kpis' }), growth = growthCard();
  var attn = h('div', { class: 'rows' }), recent = h('div', { class: 'rows' });
  root.appendChild(greet); root.appendChild(kpis);
  root.appendChild(growth.el);
  var bill = billingCard(); root.appendChild(bill.el);
  root.appendChild(h('section', { class: 'card', 'aria-labelledby': 'h-at', style: 'margin:18px 0' }, [h('h2', { id: 'h-at' }, 'Needs attention'), h('p', { class: 'sub', style: 'margin-bottom:10px' }, 'Under-age reports and cases waiting for a person'), attn]));
  root.appendChild(h('section', { class: 'card', 'aria-labelledby': 'h-rc' }, [h('h2', { id: 'h-rc' }, 'Recent sign-ins'), h('p', { class: 'sub', style: 'margin-bottom:10px' }, 'The newest first'), recent]));
  function kpi(l, v, s, tone) { return h('div', { class: 'card kpi ' + (tone || ''), }, [h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), h('div', { class: 's' }, s)]); }
  function refresh() {
    return Promise.all([call('/api/admin/stats?days=14&limit=8'), call('/api/admin/mod/queue?status=attention&limit=5')]).then(function (rs) {
      var s = rs[0].json, q = rs[1].json, T = s.totals, d0 = s.daily[0], d1 = s.daily[1] || { signIns: 0, newUsers: 0 };
      var week = 0; s.daily.slice(0, 7).forEach(function (d) { week += d.newUsers; });
      var C = q.counts || {}; clear(kpis);
      [kpi('Accounts', num(T.accounts), '+' + num(week) + ' in the last 7 days'),
        kpi('Sign-ins today', num(T.signInsToday), 'Yesterday: ' + num(d1.signIns)),
        kpi('New today', num(T.newToday), 'Yesterday: ' + num(d1.newUsers)),
        kpi('Used the app today', num(T.usedToday), T.accounts ? Math.round(T.usedToday / T.accounts * 100) + '% of accounts' : 'No accounts yet'),
        kpi('Open reports', num(C.open), C.attention ? num(C.attention) + ' need a person' : 'Nothing urgent', C.attention ? 'warn' : ''),
        kpi('Paused now', num(C.suspended), 'Pauses that have not ended'),
        kpi('Banned', num(C.banned), 'Until you lift them', C.banned ? 'bad' : '')].forEach(function (k) { kpis.appendChild(k); });
      growth.refresh(); bill.refresh();
      clear(attn);
      if (!q.cases.length) attn.appendChild(h('div', { class: 'empty', style: 'padding:24px 8px' }, [h('span', { class: 'badge ok' }, [icon('check', 14), 'All clear']), h('p', null, 'Nobody is waiting for a decision.')]));
      q.cases.forEach(function (c) {
        attn.appendChild(h('a', { class: 'row', href: '#/reports/' + encodeURIComponent(c.uid) }, [avatar(c.username), h('div', { class: 'grow' }, [h('div', { class: 't' }, c.username || '(no name)'), h('div', { class: 'm' }, c.openReports + ' open · ' + rel(c.lastAt))]), h('div', { class: 'bgs' }, [caseBadges(c, true)])]));
      });
      clear(recent);
      if (!s.recent.length) recent.appendChild(h('p', { class: 'mut', style: 'padding:10px' }, 'No sign-ins in the last 14 days.'));
      s.recent.slice(0, 8).forEach(function (e) {
        recent.appendChild(h('div', { class: 'row' }, [avatar(e.name || e.mobile), h('div', { class: 'grow' }, [h('div', { class: 't' }, e.name || e.mobile), h('div', { class: 'm num' }, dt(e.at))]), e.isNew ? h('span', { class: 'badge ok' }, 'new') : null]));
      });
    });
  }
  return { refresh: refresh, destroy: growth.destroy };
}

/* ---------- Reports ---------- */
function strikeDots(n) {
  var d = h('span', { class: 'dots', role: 'img', 'aria-label': n + (n === 1 ? ' strike' : ' strikes') });
  for (var i = 0; i < 3; i++) d.appendChild(h('i', { class: i < n ? 'f' + (n >= 3 ? ' r' : '') : '' }));
  if (n > 3) d.appendChild(h('span', { class: 'mut num', style: 'font-size:12px' }, '+' + (n - 3)));
  return d;
}
function caseBadges(c, short) {
  var b = h('span', { style: 'display:contents' });
  if (c.reasons && c.reasons.underage) b.appendChild(h('span', { class: 'badge bad' }, [icon('alert', 13), 'Under-age']));
  if (c.banned) b.appendChild(h('span', { class: 'badge bad' }, 'Banned'));
  else if (c.suspendedUntil > Date.now()) b.appendChild(h('span', { class: 'badge warn' }, short ? 'Paused' : 'Paused · ' + left(c.suspendedUntil)));
  if (c.needsReview) b.appendChild(h('span', { class: 'badge warn' }, 'Needs review'));
  if (!short && !c.banned && !(c.suspendedUntil > Date.now()) && !c.needsReview && !c.openReports) b.appendChild(h('span', { class: 'badge mute' }, 'Reviewed'));
  return b;
}
var repState = { f: 'open', q: '', off: 0 };
var PAGE_SIZE = 24;
var ACTION_TEXT = { dismiss: 'Reports dismissed', suspend_24h: 'Paused for 24 hours', suspend_7d: 'Paused for 7 days', ban: 'Banned', lift: 'Restrictions lifted' };
function pageReports(root) {
  var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Filter cases' }), list = h('div', { 'aria-live': 'polite' });
  var sb = searchBox('Search by username', 'Search username', function (v) { repState.q = v; repState.off = 0; refresh().catch(failed(refresh)); });
  root.appendChild(h('div', { class: 'bar-t' }, [seg, sb[0]])); root.appendChild(list);
  if (repState.q) sb[1].value = repState.q;
  var counts = {}, drawer = null, drawerUid = '';
  var FIL = [['open', 'Open', 'open'], ['review', 'Needs review', 'needsReview'], ['paused', 'Paused', 'suspended'], ['banned', 'Banned', 'banned'], ['all', 'All', 'all']];
  function drawSeg() {
    clear(seg);
    FIL.forEach(function (f) {
      seg.appendChild(h('button', { type: 'button', 'aria-pressed': String(repState.f === f[0]), onclick: function () { repState.f = f[0]; repState.off = 0; drawSeg(); refresh().catch(failed(refresh)); } }, [f[1], h('span', { class: 'c' }, counts[f[2]] == null ? '' : num(counts[f[2]]))]));
    });
  }
  function card(c) {
    var chips = h('div', { class: 'chips' }), rs = Object.keys(c.reasons || {});
    rs.sort(function (a, b) { return (b === 'underage') - (a === 'underage') || c.reasons[b] - c.reasons[a]; });
    rs.forEach(function (r) { chips.appendChild(h('span', { class: 'chip' + (r === 'underage' ? ' bad' : '') }, [reasonName(r), h('b', null, '×' + c.reasons[r])])); });
    return h('a', { class: 'case' + (c.reasons && c.reasons.underage && c.openReports ? ' young' : ''), href: '#/reports/' + encodeURIComponent(c.uid) }, [
      h('div', { class: 'hd' }, [avatar(c.username, true), h('div', { style: 'min-width:0;flex:1' }, [h('div', { class: 'nm' }, c.username || '(no name)'), h('div', { class: 'm mut num' }, c.mobileMasked)]), strikeDots(c.strikes)]),
      h('div', { class: 'badges' }, [caseBadges(c, false)]), chips,
      h('div', { class: 'ft' }, [h('span', null, c.openReports + ' open of ' + c.totalReports + (c.totalReports === 1 ? ' report' : ' reports')), h('span', null, 'Last ' + rel(c.lastAt))])]);
  }
  function refresh() {
    var url = '/api/admin/mod/queue?status=' + repState.f + '&limit=' + PAGE_SIZE + '&offset=' + repState.off + '&search=' + encodeURIComponent(repState.q);
    return call(url).then(function (r) {
      var j = r.json; if (!j.cases) throw new Error('bad answer');
      counts = j.counts; setBadge(counts.open); drawSeg(); clear(list);
      if (!j.cases.length) {
        list.appendChild(repState.q ? emptyBox('No match', 'No case has a username like that.', false)
          : repState.f === 'open' ? emptyBox('All clear', 'No open reports. Nobody is waiting for a decision right now.') : emptyBox('Nothing here', 'No cases in this list.', false));
        return;
      }
      var g = h('div', { class: 'cases' }); j.cases.forEach(function (c) { g.appendChild(card(c)); }); list.appendChild(g);
      var p = pagerEl(j.total, j.offset, PAGE_SIZE, function (o) { repState.off = o; refresh().catch(failed(refresh)); window.scrollTo(0, 0); }); if (p) list.appendChild(p);
    });
  }
  /* the case drawer */
  function openCase(uid) {
    if (drawer && drawerUid === uid) return;
    if (drawer) { var d0 = drawer; drawer = null; d0.close(); }
    drawerUid = uid;
    call('/api/admin/mod/queue?status=all&uid=' + encodeURIComponent(uid)).then(function (r) {
      var c = r.json.cases && r.json.cases[0];
      if (!c) { toast('That case was not found.', true); location.hash = '#/reports'; return; }
      if (drawerUid !== uid) return;
      var body = h('div', { style: 'display:contents' });
      drawer = openLayer('drawer', 'cT', body, function () { drawer = null; drawerUid = ''; if (/^#\/reports\/./.test(location.hash)) location.hash = '#/reports'; });
      fill(body, c);
    }, function (e) { drawerUid = ''; failed(function () { openCase(uid); })(e); });
  }
  var pending = {};
  function fill(body, c) {
    clear(body);
    var paused = c.suspendedUntil > Date.now(), note = h('textarea', { class: 'field', id: 'cn', maxlength: 300, placeholder: 'Why are you doing this? It is saved in the Activity log.' });
    var btns = [];
    function act(action, label, cls, confirm) {
      var b = h('button', { class: 'btn ' + cls, type: 'button', onclick: function () { go(b, action, confirm); } }, label); btns.push(b); return b;
    }
    function go(b, action, confirm) {
      var run = function () {
        btns.forEach(function (x) { x.disabled = true; }); b.classList.add('busy');
        var id = pending[c.uid + action] || (pending[c.uid + action] = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)));
        call('/api/admin/mod/action', { uid: c.uid, action: action, note: note.value.trim(), requestId: id }).then(function (r) {
          if (r.status !== 200) { toast('Not done: ' + (r.json.error || r.status), true); delete pending[c.uid + action]; fill(body, c); return; }
          delete pending[c.uid + action]; toast(ACTION_TEXT[action]); fill(body, r.json.case); refresh().then(refreshBadge).catch(function () { /* banner on next refresh */ });
        }, function (e) { if (!e.handled) toast(e.net ? 'No connection. Nothing was changed yet. Press the button again to retry.' : 'Not done. Try again.', true); fill(body, c); });
      };
      if (!confirm) return run();
      confirm().then(function (ok) { if (ok) run(); });
    }
    var who = c.username || 'this person';
    var actions = [];
    if (c.openReports > 0 || c.needsReview) actions.push(act('dismiss', 'Dismiss', '', null));
    if (!c.banned) actions.push(act('suspend_24h', 'Pause 24 h', '', null), act('suspend_7d', 'Pause 7 days', '', null),
      act('ban', 'Ban', 'bad', function () { return confirmBox('Ban ' + who + '?', who + ' will not be able to start or receive calls until you press Lift. Their open reports are marked as handled. You can undo this at any time.', 'Yes, ban', true); }));
    if (c.banned || paused || c.needsReview) actions.push(act('lift', 'Lift', 'ok', function () { return confirmBox('Lift the restrictions?', who + ' can use calls again straight away. The pause or ban ends and the review flag is cleared. Their strikes stay on record.', 'Yes, lift', false); }));
    var tl = h('ol', { class: 'tl' });
    c.reports.forEach(function (r) {
      var tone = r.reason === 'underage' ? 'bad' : r.status === 'open' ? 'warn' : 'mute';
      tl.appendChild(h('li', { class: tone }, [h('div', { class: 'h' }, [h('b', null, reasonName(r.reason)), r.counted ? h('span', { class: 'badge' }, 'Counted') : h('span', { class: 'badge mute' }, 'Repeat'),
        h('span', { class: 'badge ' + (r.status === 'open' ? 'warn' : r.status === 'actioned' ? 'ok' : 'mute') }, r.status === 'open' ? 'Not reviewed' : r.status === 'actioned' ? 'Acted on' : 'Dismissed')]),
        h('div', { class: 'm num' }, dt(r.at) + ' · ' + callLen(r.callSeconds) + ' · reported by ' + (r.reporterUsername || 'someone'))]));
    });
    var strikeLine = c.strikes === 0 ? 'No strikes yet. A first strike is a 24 hour pause, later strikes are 7 days.' : c.strikes + (c.strikes === 1 ? ' strike' : ' strikes') + ' so far. ' + (c.strikes >= 3 ? 'From the third strike a person has to review the case.' : 'The next automatic pause is ' + (c.strikes >= 1 ? '7 days.' : '24 hours.'));
    add(body, [
      h('div', { class: 'dh' }, [avatar(c.username, true), h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'cT', style: 'font-size:21px;letter-spacing:-.02em;overflow:hidden;text-overflow:ellipsis' }, c.username || '(no name)'), h('div', { class: 'mut num' }, c.mobileMasked)]),
        h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Close', onclick: function () { drawer && drawer.close(); } }, icon('x', 20))]),
      h('div', { class: 'db' }, [
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [caseBadges(c, false)]),
        c.reasons.underage && c.openReports ? h('div', { class: 'callout bad' }, 'Under-age report. This person is on hold until you decide.') : (c.banned ? h('div', { class: 'callout bad' }, 'Banned. They cannot use calls until you press Lift.') : paused ? h('div', { class: 'callout warn' }, 'Paused until ' + dt(c.suspendedUntil) + ' (' + until(c.suspendedUntil) + ').') : null),
        h('div', { class: 'facts' }, [h('div', { class: 'fact' }, [h('div', { class: 'k' }, 'Strikes'), h('div', { class: 'v' }, [strikeDots(c.strikes)])]), h('div', { class: 'fact' }, [h('div', { class: 'k' }, 'Open reports'), h('div', { class: 'v num' }, String(c.openReports))]), h('div', { class: 'fact' }, [h('div', { class: 'k' }, 'All reports'), h('div', { class: 'v num' }, String(c.totalReports))])]),
        h('div', null, [h('h3', { class: 'sec' }, 'Timeline'), tl, c.totalReports > c.reports.length ? h('p', { class: 'mut' }, 'Showing the newest ' + c.reports.length + ' of ' + c.totalReports + '.') : null]),
        h('p', { class: 'mut' }, strikeLine),
        h('div', null, [h('label', { class: 'lbl', for: 'cn' }, 'Note (optional)'), note])]),
      h('div', { class: 'df' }, actions)]);
  }
  drawSeg();
  return {
    refresh: refresh,
    arg: function (uid) { if (uid) openCase(uid); else if (drawer) { var d = drawer; drawer = null; drawerUid = ''; d.close(); } },
    destroy: function () { drawer = null; drawerUid = ''; }
  };
}

/* ---------- People ---------- */
var pplState = { days: 30, q: '', sort: 'login', dir: 'desc', off: 0 };
var PEOPLE_SIZE = 50;
function pagePeople(root) {
  var rangeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Range' }), tbody = h('tbody'), info = h('p', { class: 'mut', 'aria-live': 'polite' }), foot = h('div');
  var sb = searchBox('Search by name or number', 'Search name or number', function (v) { pplState.q = v; pplState.off = 0; refresh().catch(failed(refresh)); });
  if (pplState.q) sb[1].value = pplState.q;
  var SORTS = [['login', 'Last sign-in'], ['name', 'Name'], ['joined', 'Joined'], ['used', 'Last used'], ['signins', 'Sign-ins']];
  var sel = h('select', { class: 'field only-m', 'aria-label': 'Sort by', style: 'max-width:200px', onchange: function () { pplState.sort = sel.value; pplState.off = 0; refresh().catch(failed(refresh)); } }, SORTS.map(function (s) { return h('option', { value: s[0] }, 'Sort: ' + s[1]); }));
  sel.value = pplState.sort;
  function drawRange() {
    clear(rangeSeg);
    [7, 30, 90].forEach(function (d) { rangeSeg.appendChild(h('button', { type: 'button', 'aria-pressed': String(pplState.days === d), onclick: function () { pplState.days = d; pplState.off = 0; drawRange(); refresh().catch(failed(refresh)); } }, d + ' days')); });
  }
  var head = h('tr');
  function drawHead() {
    clear(head);
    [['name', 'Name'], [null, 'Mobile'], ['joined', 'Joined'], ['login', 'Last sign-in'], ['used', 'Last used'], ['signins', 'Sign-ins']].forEach(function (c) {
      var th = h('th', { scope: 'col', 'aria-sort': c[0] && pplState.sort === c[0] ? (pplState.dir === 'asc' ? 'ascending' : 'descending') : null });
      if (c[0]) th.appendChild(h('button', { type: 'button', onclick: function () { if (pplState.sort === c[0]) pplState.dir = pplState.dir === 'asc' ? 'desc' : 'asc'; else { pplState.sort = c[0]; pplState.dir = c[0] === 'name' ? 'asc' : 'desc'; } sel.value = pplState.sort; pplState.off = 0; drawHead(); refresh().catch(failed(refresh)); } }, [c[1], pplState.sort === c[0] ? icon(pplState.dir === 'asc' ? 'up' : 'down', 13) : null])); else th.textContent = c[1];
      head.appendChild(th);
    });
    head.appendChild(h('th', { scope: 'col' }, 'Status'));
  }
  root.appendChild(h('div', { class: 'bar-t' }, [sb[0], rangeSeg, sel]));
  root.appendChild(info);
  root.appendChild(h('div', { class: 'tblwrap', style: 'margin-top:12px' }, h('table', { class: 'tbl' }, [h('caption', { class: 'sr' }, 'Accounts'), h('thead', null, head), tbody])));
  root.appendChild(foot); drawRange(); drawHead();
  function refresh() {
    var u = '/api/admin/stats?days=' + pplState.days + '&limit=' + PEOPLE_SIZE + '&offset=' + pplState.off + '&sort=' + pplState.sort + '&dir=' + pplState.dir + '&search=' + encodeURIComponent(pplState.q);
    return call(u).then(function (r) {
      var j = r.json; if (!j.people) throw new Error('bad answer');
      info.textContent = num(j.peopleTotal) + (j.peopleTotal === 1 ? ' account' : ' accounts') + (pplState.q ? ' match' : '') + ' · sign-ins counted over the last ' + j.days + ' days';
      clear(tbody); clear(foot);
      if (!j.people.length) { foot.appendChild(emptyBox('No accounts found', pplState.q ? 'Nobody matches that search.' : 'Accounts will show here after the first sign-in.', false)); return; }
      j.people.forEach(function (p) {
        var st = p.banned ? h('span', { class: 'badge bad' }, 'Banned') : p.pausedUntil > Date.now() ? h('span', { class: 'badge warn' }, 'Paused') : null;
        tbody.appendChild(h('tr', null, [h('td', { class: 'nm-c', 'data-l': 'Name' }, p.name || '—'), h('td', { 'data-l': 'Mobile', class: 'num' }, p.mobile), h('td', { 'data-l': 'Joined' }, p.createdAt ? dOnly(p.createdAt) : '-'),
          h('td', { 'data-l': 'Last sign-in' }, p.lastLoginAt ? dt(p.lastLoginAt) : '-'), h('td', { 'data-l': 'Last used' }, p.lastUsedDay ? dOnly(p.lastUsedDay + 'T12:00:00Z') : '-'), h('td', { 'data-l': 'Sign-ins', class: 'num' }, String(p.signIns)), h('td', { 'data-l': 'Status' }, st || h('span', { class: 'mut' }, '–'))]));
      });
      var p = pagerEl(j.peopleTotal, j.offset, PEOPLE_SIZE, function (o) { pplState.off = o; refresh().catch(failed(refresh)); window.scrollTo(0, 0); }); if (p) foot.appendChild(p);
    });
  }
  return { refresh: refresh };
}

/* ---------- Activity ---------- */
var actTab = 'mod';
var ACT_BADGE = { dismiss: ['Dismissed', 'mute'], suspend_24h: ['Paused 24 h', 'warn'], suspend_7d: ['Paused 7 days', 'warn'], ban: ['Banned', 'bad'], lift: ['Lifted', 'ok'] };
function pageActivity(root) {
  var tabs = h('div', { class: 'seg tabs', role: 'group', 'aria-label': 'Log' }), box = h('div', { class: 'card' });
  root.appendChild(tabs); root.appendChild(box);
  function drawTabs() {
    clear(tabs);
    [['mod', 'Moderation actions'], ['access', 'Sign-ins to admin']].forEach(function (t) { tabs.appendChild(h('button', { type: 'button', 'aria-pressed': String(actTab === t[0]), onclick: function () { actTab = t[0]; drawTabs(); refresh().catch(failed(refresh)); } }, t[1])); });
  }
  function refresh() {
    return call(actTab === 'mod' ? '/api/admin/mod/audit?limit=200' : '/api/admin/access?limit=100').then(function (r) {
      var rows = r.json.rows; if (!rows) throw new Error('bad answer'); clear(box);
      if (!rows.length) { box.appendChild(emptyBox(actTab === 'mod' ? 'No actions yet' : 'Nothing logged yet', actTab === 'mod' ? 'When you pause, ban, dismiss or lift, it is written here.' : 'Every sign-in to this admin panel is written here.', false)); return; }
      var tl = h('ol', { class: 'tl' });
      rows.forEach(function (x) {
        if (actTab === 'mod') {
          var b = ACT_BADGE[x.action] || [x.action, 'mute'];
          tl.appendChild(h('li', { class: b[1] }, [h('div', { class: 'h' }, [h('span', { class: 'badge ' + b[1] }, b[0]), h('b', null, x.username || '(no name)'), x.reports ? h('span', { class: 'mut', style: 'font-size:13px' }, x.reports + (x.reports === 1 ? ' report' : ' reports')) : null]),
            x.note ? h('div', { class: 'note-t' }, x.note) : null, h('div', { class: 'm num' }, dt(x.at) + ' · ' + rel(x.at))]));
        } else {
          tl.appendChild(h('li', { class: x.ok ? 'ok' : 'bad' }, [h('div', { class: 'h' }, [h('span', { class: 'badge ' + (x.ok ? 'ok' : 'bad') }, x.ok ? 'Signed in' : 'Wrong key'), h('span', { class: 'mut num' }, 'Device ' + x.who)]), h('div', { class: 'm num' }, dt(x.at) + ' · ' + rel(x.at))]));
        }
      });
      box.appendChild(tl);
    });
  }
  drawTabs();
  return { refresh: refresh };
}

/* ---------- System ---------- */
function pageSystem(root) {
  var tiles = h('div', { class: 'tiles' }), ai = h('section', { class: 'card', style: 'margin-top:18px' }), al = h('section', { class: 'card', style: 'margin-top:18px' }), files = h('section', { class: 'card', style: 'margin-top:18px' }), vs = h('section', { class: 'card', style: 'margin-top:18px' });
  var ag = h('section', { class: 'card', style: 'margin-top:18px', id: 'agecard' });
  root.appendChild(tiles); root.appendChild(ai); root.appendChild(vs); root.appendChild(ag); root.appendChild(al); root.appendChild(files);
  function tile(title, ok, value, fix, optional) {
    return h('div', { class: 'card tile' }, [h('div', { class: 'hd' }, [h('span', { class: 'sdot ' + (ok ? 'ok' : 'warn'), role: 'img', 'aria-label': ok ? 'Working' : 'Needs attention' }), title]), h('div', { class: 'st' }, value),
      !ok && fix ? h('div', { class: 'fix' }, [optional ? 'Optional. ' : 'How to fix: ', fix]) : null]);
  }
  function info(title, value, sub) { return h('div', { class: 'card tile' }, [h('div', { class: 'hd mut' }, title), h('div', { class: 'st num' }, value), sub ? h('div', { class: 'mut', style: 'font-size:13px' }, sub) : null]); }
  var code = function (t) { return h('code', null, t); };
  var rs = function (n) { return '\u20B9' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); };
  var mb = function (n) { return n >= 1024 ? (Math.round(n / 102.4) / 10) + ' GB' : num(n) + ' MB'; };
  function stat(label, value, sub) { return h('div', null, [h('span', null, label), h('b', { class: 'num' }, value), h('span', null, sub)]); }
  function drawAi(u) {
    clear(ai); ai.appendChild(h('h2', null, 'AI use and cost'));
    ai.appendChild(h('p', { class: 'sub' }, 'Estimates only: uses counted by the server, times the prices you set. Not a bill.'));
    if (!u) { ai.appendChild(h('p', { class: 'mut', style: 'margin-top:10px' }, 'The AI numbers could not be loaded.')); return; }
    var D = u.days, k = u.pricesSet, t = D[D.length - 1];
    function sum(n, f) { var a = 0; D.slice(-n).forEach(function (r) { a += f(r) || 0; }); return a; }
    var tot = function (r) { return r.total; }, cost = function (r) { return r.costInr; };
    function two(n) { return num(sum(n, tot)) + ' uses'; }
    function cst(n) { return k ? '\u2248 ' + rs(sum(n, cost)) : 'cost unknown'; }
    ai.appendChild(h('div', { class: 'astats' }, [stat('Today', two(1), cst(1)), stat('Last 7 days', two(7), cst(7)), stat('Last 30 days', two(30), cst(30)),
      stat('Per active person today', t.people ? (k ? rs(t.costPerPersonInr) : t.callsPerPerson + ' uses') : '\u2013', t.people ? 'of ' + num(t.people) + ' people who used AI' : 'nobody yet')]));
    var v = function (r) { return k ? r.costInr : r.total; }, mx = Math.max(1, Math.max.apply(null, D.map(v))), n = D.length, bw = 600 / n;
    ai.appendChild(S('svg', { class: 'bars', viewBox: '0 0 600 110', role: 'img', 'aria-label': 'Bar chart: daily AI ' + (k ? 'cost estimate' : 'uses') + ' for the last ' + n + ' days. Today ' + (k ? rs(v(t)) : num(v(t))) + ', busiest day ' + (k ? rs(mx) : num(mx)) + '.' },
      D.map(function (r, i) { var hh = v(r) ? Math.max(2, Math.round(v(r) / mx * 104)) : 0; return S('rect', { class: i === n - 1 ? 'now' : '', x: i * bw + 1, y: 108 - hh, width: Math.max(1, bw - 2), height: hh, rx: 2 }, S('title', null, dShort(r.day) + ': ' + num(r.total) + ' uses' + (k ? ', \u2248 ' + rs(r.costInr) : ''))); })));
    ai.appendChild(h('div', { class: 'axis', 'aria-hidden': 'true' }, [h('span', null, dShort(D[0].day)), h('span', null, 'Today')]));
    var b = u.budget;
    if (b.on) ai.appendChild(h('div', { class: 'frow' }, [h('div', null, [h('span', null, 'Today against the daily budget'), h('span', { class: 'mut num' }, rs(b.spentTodayInr) + ' of ' + rs(b.inr) + (b.over ? ' (over)' : ''))]), h('div', { class: 'fbar' + (b.over ? ' over' : b.pct >= 80 ? ' near' : ''), role: 'img', 'aria-label': b.pct + ' percent of the daily budget' }, h('i', { style: 'width:' + Math.min(100, b.pct) + '%' }))]));
    var st = u.stop;
    if (st && st.on) ai.appendChild(h('div', { class: 'frow' }, [h('div', null, [h('span', null, 'AI stop budget (all users, built-in prices if none set)'), h('span', { class: 'mut num' }, rs(st.spentInr) + ' used, ' + rs(st.leftInr) + ' left of ' + rs(st.budgetInr) + (st.active ? ' - AI IS PAUSED until midnight India time' : ''))]), h('div', { class: 'fbar' + (st.active ? ' over' : st.pct >= 80 ? ' near' : ''), role: 'img', 'aria-label': st.pct + ' percent of the AI stop budget' }, h('i', { style: 'width:' + Math.min(100, st.pct) + '%' }))]));
    ai.appendChild(h('p', { class: 'mut', style: 'font-size:13px;margin-top:10px' }, !k ? ['Set prices to see cost: put ', code('AI_COST_CHAT_INR'), ', ', code('AI_COST_STT_INR'), ', ', code('AI_COST_TTS_INR'), ' and ', code('AI_COST_OTHER_INR'), ' (rupees per use) in .env.'] : !b.on ? ['No daily budget set. Set ', code('AI_DAILY_BUDGET_INR'), ' to get one alert on the day it is passed.'] : null));
  }
  function drawVs(v) {
    clear(vs); vs.appendChild(h('h2', null, 'Voice speed'));
    vs.appendChild(h('p', { class: 'sub' }, 'From the end of the learner’s speech to Kai’s first sound, last 7 days. Target: p95 under ' + ((v && v.targetP95Ms) || 1200) / 1000 + ' s.'));
    if (!v || !v.turns) { vs.appendChild(h('p', { class: 'mut', style: 'margin-top:10px' }, v ? 'No voice turns measured yet.' : 'The voice numbers could not be loaded.')); return; }
    var ms = function (x) { return x == null ? '–' : (x / 1000).toFixed(2) + ' s'; }, f = v.phases.firstAudioMs, on = v.stream.on, off = v.stream.off;
    vs.appendChild(h('div', { class: 'astats' }, [stat('First sound p50', ms(f.p50), num(v.turns) + ' turns'), stat('First sound p95', ms(f.p95), f.p95 != null && f.p95 <= v.targetP95Ms ? 'On target' : 'Above target'),
      stat('Streaming on', ms(on.p50), num(on.n) + ' turns (p50)'), stat('Streaming off', ms(off.p50), num(off.n) + ' turns (p50)')]));
    [['silenceMs', 'Waiting for the end of speech'], ['sttMs', 'Speech to text'], ['replyMs', 'Tutor answer (first piece)'], ['ttftMs', 'Model first word'], ['llmMs', 'Model whole answer'], ['ttsMs', 'First voice piece']].forEach(function (r) {
      var p = v.phases[r[0]]; vs.appendChild(h('div', { class: 'frow' }, h('div', null, [h('span', null, r[1]), h('span', { class: 'mut num' }, p.n ? 'p50 ' + ms(p.p50) + ' · p95 ' + ms(p.p95) : 'not measured')])));
    });
  }
  /* FEAT-007 age gate: counts only, never a list of people. GET /api/admin/age answers 404 when AGE_GATE is off. */
  function mask10(d) { return d.length >= 7 ? d.slice(0, 2) + 'xxxx' + d.slice(-4) : 'xxxx'; }
  function tenDigits(v) { var d = String(v || '').replace(/\D/g, ''); if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2); if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1); return /^[6-9]\d{9}$/.test(d) ? d : ''; }
  function optNum(v, sub) { return typeof v === 'number' && isFinite(v) ? [num(v), sub] : ['–', 'Not counted yet']; }
  function drawAge(a) {
    clear(ag);
    if (!a) { ag.appendChild(h('h2', null, 'Age gate')); ag.appendChild(h('p', { class: 'mut', style: 'margin-top:10px' }, 'The age gate numbers could not be loaded.')); return; }
    var on = a.gate === true;
    ag.appendChild(h('div', { class: 'chead' }, [h('div', null, [h('h2', null, 'Age gate'), h('p', { class: 'sub' }, 'Counts only. Nobody is listed here.')]),
      h('span', { class: 'badge ' + (on ? 'ok' : 'mute'), 'data-age': 'switch', style: 'margin-left:auto' }, on ? 'Switch: on' : 'Switch: off')]));
    if (!on) {
      ag.appendChild(h('p', { class: 'mut' }, ['The age gate is off. Everyone uses the app as before. To switch it on, set ', code('AGE_GATE=1'), ' in .env and restart. See DEPLOY.md.']));
      return;
    }
    var c = a.counts || {}, k = a.consent || {};
    var u13 = optNum(a.under13Erased, 'Under 13: account erased'), sms = optNum(a.consentSmsToday, 'Parent codes sent today'), drop = optNum(a.minorEventsDropped, 'Not recorded for minors');
    ag.appendChild(h('div', { class: 'astats', 'data-age': 'counts' }, [
      stat('18 and over', num(c['18+']), 'Use the app as before'),
      stat('13-17 with consent', num(k.given), 'Minor safe mode'),
      stat('13-17 waiting', num(k.pending), 'Waiting for a parent'),
      stat('Not answered yet', num(c.unknown), 'Asked at next app open'),
      stat('Under 13', u13[0], u13[1]),
      stat('Consent SMS today', sms[0], sms[1]),
      stat('Minors’ events dropped', drop[0], drop[1])]));
    var inp = h('input', { class: 'field', id: 'agemob', type: 'tel', inputmode: 'numeric', autocomplete: 'off', maxlength: 14, placeholder: '10-digit mobile number', style: 'max-width:260px' });
    var err = h('p', { role: 'alert', style: 'font-size:13px;margin-top:6px;color:var(--bad)' });
    var go = h('button', { class: 'btn bad', type: 'submit' }, 'Reset age');
    var form = h('form', { novalidate: true, 'data-age': 'reset', onsubmit: function (e) {
      e.preventDefault(); err.textContent = '';
      var d = tenDigits(inp.value);
      if (!d) { err.textContent = 'Enter a 10-digit mobile number.'; inp.focus(); return; }
      var m = mask10(d);
      confirmBox('Reset the age for ' + m + '?', 'Their age answer and any parent consent are removed. The app asks their age again at the next open. This is written to the audit log.', 'Reset age', true).then(function (yes) {
        if (!yes) return;
        go.disabled = true; go.classList.add('busy');
        call('/api/admin/age/reset', { mobile: d }).then(function (r) {
          if (r.status === 200 && r.json.ok) { inp.value = ''; toast('Age reset for ' + m + '. The app will ask again.'); return refresh(); }
          err.textContent = r.status === 404 && r.json.error === 'NO_USER' ? 'No account has that number.' : r.status === 404 ? 'The age gate is off.' : r.status === 400 ? 'Enter a 10-digit mobile number.' : 'The reset did not work. Try again.';
        }, failed()).then(function () { go.classList.remove('busy'); go.disabled = false; });
      });
    } }, [h('label', { class: 'lbl', for: 'agemob' }, 'Fix a wrong age tap'), h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, [inp, go]), err]);
    ag.appendChild(h('h3', { class: 'sec', style: 'margin-top:8px' }, 'Reset an account’s age'));
    ag.appendChild(form);
  }
  function ageInfo() { return call('/api/admin/age').then(function (r) { return r.status === 200 ? r.json : r.status === 404 ? { gate: false } : null; }, function (e) { if (e && e.handled) throw e; return null; }); }
  var KINDS = [['started', 'Server started'], ['stopping', 'Server shutting down'], ['disk', 'Disk almost full'], ['errorSpike', 'Error spike'], ['aiTrouble', 'AI trouble'], ['uncaught', 'Unexpected error'], ['budget', 'Daily AI budget']];
  function drawAl(o) {
    clear(al);
    if (!o) { al.appendChild(h('h2', null, 'Alerts')); al.appendChild(h('p', { class: 'mut', style: 'margin-top:10px' }, 'The alert settings could not be loaded.')); return; }
    var btn = h('button', { class: 'btn', type: 'button', disabled: !o.configured, onclick: function () {
      confirmBox('Send a test alert?', 'One short test message will be sent to your alert channel now. Use it to check that the right people receive it.', 'Send test alert').then(function (yes) {
        if (!yes) return;
        btn.disabled = true; btn.classList.add('busy');
        call('/api/admin/ops/test', {}).then(function (r) { var d = r.json.delivered === true; toast(d ? 'Test alert delivered' + (r.json.repeated ? ' (sent a moment ago)' : '') : r.json.configured === false ? 'No alert channel is set' : 'The channel did not accept the test alert', !d); return refresh(); }, failed()).then(function () { btn.classList.remove('busy'); btn.disabled = !o.configured; });
      });
    } }, ibtn('alert', 'Send test alert'));
    al.appendChild(h('div', { class: 'chead' }, [h('div', null, [h('h2', null, 'Alerts'), h('p', { class: 'sub' }, o.configured ? 'Alert channel: configured' + (o.viaFallback ? ' (using the moderator channel)' : '') : 'Alert channel: not set')]), btn]));
    if (!o.configured) al.appendChild(h('div', { class: 'fix callout warn' }, ['How to fix: set ', code('OPS_WEBHOOK_URL'), ' in .env to a Slack-style webhook address and restart. See OPS.md.']));
    al.appendChild(h('div', { class: 'chips' }, KINDS.map(function (a) { var on = o.alerts[a[0]] === true; return h('span', { class: 'badge ' + (on ? 'ok' : 'mute') }, a[1] + (on ? ': on' : ': off')); })));
    al.appendChild(h('h3', { class: 'sec' }, 'Last alerts'));
    al.appendChild(o.recent.length ? h('ul', { class: 'alog' }, o.recent.map(function (r) { return h('li', null, [h('span', { class: 'when' }, rel(r.at)), h('span', { class: 'badge ' + (r.delivered === true ? 'ok' : r.delivered === false ? 'bad' : 'mute') }, r.delivered === true ? 'sent' : r.delivered === false ? 'not delivered' : 'sending'), h('span', null, r.text)]); }))
      : h('p', { class: 'mut' }, 'No alerts sent since the server started.'));
  }
  function opt(path) { return call(path).then(function (r) { return r.status === 200 ? r.json : null; }, function (e) { if (e && e.handled) throw e; return null; }); }
  function refresh() {
    return Promise.all([call('/api/admin/system'), opt('/api/admin/ai-usage?days=30'), opt('/api/admin/ops'), opt('/api/admin/voice-speed?days=7'), ageInfo()]).then(function (all) {
      var s = all[0].json; clear(tiles); drawAi(all[1]); drawAl(all[2]); drawVs(all[3]); drawAge(all[4]);
      var D = s.disk, bk = s.lastBackupAt ? Date.parse(s.lastBackupAt) : NaN, bkOk = !isNaN(bk) && Date.now() - bk <= 36 * 3600000;
      [tile('AI chat', s.ai, s.ai ? 'On' : 'Off', ['Set ', code('GROQ_API_KEY'), ' or ', code('OPENROUTER_API_KEY'), ' in .env.']),
        tile('Speech to text', s.stt, s.stt ? 'On' : 'Off', ['Set ', code('GROQ_API_KEY'), ' in .env.']),
        tile('Studio voice server', s.voice, s.voice ? 'Running' : 'Not reachable', ['Start the voice server and check ', code('MITHI_URL'), ' in .env.']),
        tile('SMS sign-in codes', s.sms, s.sms ? 'Configured' : 'Not set', ['Set ', code('FAST2SMS_API_KEY'), ' in .env.']),
        tile('Moderator alerts', s.alerts, s.alerts ? 'Configured' : 'Not set', ['Set ', code('MOD_WEBHOOK_URL'), ' to get chat alerts.'], true),
        tile('Disk space', !!(D && D.ok), D ? mb(D.freeMB) + ' free' : 'Unknown', D ? 'Free some space or make the disk bigger (see OPS.md, Disk full).' : 'This server cannot report free space.'),
        tile('Last backup', bkOk, isNaN(bk) ? 'Unknown' : rel(bk), ['Run ', code('deploy/backup.sh'), ' and schedule it every night. Amber when older than 36 hours or never recorded.']),
        tile('Call relay (TURN)', s.turn, s.turn ? 'On' : 'Off', ['Set ', code('TURN_URLS'), ' and ', code('TURN_SECRET'), ' (see ', code('deploy/turn/README.md'), '). Without it calls can fail on mobile data.']),
        info('Server uptime', dur(s.uptimeSeconds), 'Mode: ' + s.env + (s.version ? ' \u00B7 v' + s.version : '')),
        info('Waiting to match', num(s.queue), 'People in the matchmaking queue'), info('Live calls', num(s.calls), 'Calls running now'),
        info('Accounts', num(s.accounts), 'Server time ' + dt(s.serverTime))].forEach(function (t) { tiles.appendChild(t); });
      clear(files); files.appendChild(h('h2', null, 'Data files')); files.appendChild(h('p', { class: 'sub', style: 'margin-bottom:8px' }, 'Size on disk'));
      var mx = Math.max(1, Math.max.apply(null, s.files.map(function (f) { return f.kb; })));
      s.files.forEach(function (f) { files.appendChild(h('div', { class: 'frow' }, [h('div', null, [h('span', null, f.name), h('span', { class: 'mut num' }, f.kb.toLocaleString('en-IN') + ' KB')]), h('div', { class: 'fbar' }, h('i', { style: 'width:' + Math.max(1, Math.round(f.kb / mx * 100)) + '%' }))])); });
    });
  }
  return { refresh: refresh };
}
/* ---------- Product (FEAT-003): funnel, activation, minutes spoken, calls, quizzes, AI cost. Counts from /api/admin/product ---------- */
var PKEY = 'boloAdminProduct';
var STEPN = { welcome: 'Welcome screen', login: 'Login', language: 'Language', goal: 'Goal', mic: 'Microphone', assessment: 'Level check', account: 'Your name', companion: 'Companion', rhythm: 'Daily rhythm', identity: 'Public name', home: 'Home' };
var PMET = [
  { id: 'min', label: 'Minutes spoken', sub: 'Minutes people spent speaking each day: talks with the tutor plus calls (both people in a call count).' },
  { id: 'talks', label: 'Talks', sub: 'Tutor talks saved each day (30 seconds or more), and how many different people had one.' },
  { id: 'calls', label: 'Calls', sub: 'Calls between people each day: started, and completed (30 seconds or more).' },
  { id: 'quiz', label: 'Quiz plays', sub: 'Quizzes and games finished each day.' },
  { id: 'cost', label: 'AI cost', sub: 'Estimated AI cost each day: AI uses counted by the server times your own prices. An estimate, not a bill.' }];
function pageProduct(root) {
  var P = (function () { var p = {}; try { p = JSON.parse(sget('localStorage', PKEY) || '{}') || {}; } catch (e) { p = {}; } return { range: [14, 30, 90].indexOf(p.range) >= 0 ? p.range : 14, metric: PMET.some(function (x) { return x.id === p.metric; }) ? p.metric : 'min', table: p.table === true }; })();
  var D = null, seq = 0, loading = true, loadErr = false, cur = null, ts = { c: 0, d: -1 };
  function save() { sset('localStorage', PKEY, JSON.stringify(P)); }
  var rs = function (n) { return '\u20B9' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); };
  var mmss = function (s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  var rangeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Range' }, [14, 30, 90].map(function (R) { return h('button', { type: 'button', 'data-r': R, 'aria-pressed': 'false', onclick: function () { P.range = R; save(); load(); } }, R + ' days'); }));
  var tabs = h('div', { class: 'gtabs', role: 'tablist', 'aria-label': 'What to show' }, PMET.map(function (x) { return h('button', { type: 'button', role: 'tab', id: 'pt-' + x.id, 'data-m': x.id, 'aria-controls': 'pp', 'aria-selected': 'false', tabindex: '-1', onclick: function () { pick(x.id); } }, x.label); }));
  tabs.addEventListener('keydown', function (e) {
    var i = PMET.map(function (x) { return x.id; }).indexOf(P.metric), to = e.key === 'ArrowRight' ? (i + 1) % PMET.length : e.key === 'ArrowLeft' ? (i + PMET.length - 1) % PMET.length : -1;
    if (to < 0) return; e.preventDefault(); pick(PMET[to].id); $('#pt-' + PMET[to].id).focus();
  });
  var viewSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, [['bars', 'Chart'], ['table', 'Table']].map(function (t) { return h('button', { type: 'button', 'data-t': t[0], 'aria-pressed': 'false', onclick: function () { P.table = t[0] === 'table'; save(); render(true); } }, t[1]); }));
  var head = h('section', { class: 'card gr', 'aria-labelledby': 'h-pr' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-pr' }, 'Product'), h('p', { class: 'sub' }, 'How people use Bolo. Counts only, no names or numbers.')]), rangeSeg])]);
  var statsEl = h('div', { class: 'gst', role: 'group', 'aria-label': 'Summary' }), notesEl = h('div'), msgEl = h('div');
  head.appendChild(statsEl); head.appendChild(msgEl);
  var legendEl = h('div', { class: 'glegend' }), chartBox = h('div', { class: 'chartwrap' }), tableBox = h('div'), emptyEl = h('div'), srTab = h('div'), srEl = h('p', { class: 'sr', role: 'status' });
  var chartCard = h('section', { class: 'card gr', style: 'margin-top:18px', 'aria-labelledby': 'h-pc' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-pc' }, 'Day by day'), h('p', { class: 'sub', id: 'psub' })]), viewSeg]), tabs,
    h('div', { id: 'pp', role: 'tabpanel', 'aria-labelledby': 'pt-min' }, [legendEl, emptyEl, chartBox, tableBox, notesEl, srEl, srTab])]);
  var fun = h('section', { class: 'card', style: 'margin-top:18px', 'aria-labelledby': 'h-pf' });
  root.appendChild(head); root.appendChild(chartCard); root.appendChild(fun);
  var inst = chartInst(chartBox, function () { return cur.vm; }, function () { return window.innerWidth < 560 ? 230 : 270; }, function () { return 'bars'; });
  function pick(id) { P.metric = id; save(); render(true); }
  function load() {
    var my = ++seq; loading = true; if (D && D.days !== P.range) D = null; if (!D) render(false);
    return call('/api/admin/product?days=' + P.range).then(function (r) {
      if (my !== seq) return;
      if (r.status === 200 && r.json && Array.isArray(r.json.rows) && r.json.rows.length) { D = r.json; loadErr = false; } else loadErr = true;
    }).catch(function (e) { if (my === seq && !(e && e.handled)) loadErr = true; }).then(function () { if (my !== seq) return; loading = false; render(true); });
  }
  function vmFor(d) {
    var rows = d.rows, m = P.metric, k = d.ai.pricesSet;
    function col(f) { return rows.map(function (r) { return r.tracked ? f(r) : null; }); }
    var S;
    if (m === 'min') S = [{ name: 'Minutes spoken', vals: col(function (r) { return Math.round((r.talkSeconds + r.callSeconds) / 6) / 10; }), agg: 'sum' }];
    else if (m === 'talks') S = [{ name: 'Talks', vals: col(function (r) { return r.talks; }), agg: 'sum' }, { name: 'People who talked', vals: col(function (r) { return r.talkPeople; }), agg: 'avg', c: 2, two: true }];
    else if (m === 'calls') S = [{ name: 'Calls started', vals: col(function (r) { return r.callsStarted; }), agg: 'sum' }, { name: 'Calls completed', vals: col(function (r) { return r.callsCompleted; }), agg: 'sum', c: 2, two: true }];
    else if (m === 'quiz') S = [{ name: 'Quiz plays', vals: col(function (r) { return r.quizzes; }), agg: 'sum' }];
    else S = [k ? { name: 'Estimated AI cost (rupees)', vals: rows.map(function (r) { return r.aiCostInr; }), agg: 'sum' } : { name: 'AI uses (no prices set)', vals: rows.map(function (r) { return r.aiUses; }), agg: 'sum' }];
    S.forEach(function (s) { s.f = 'n'; s.c = s.c || 1; });
    return { metric: m, B: buckets(rows, 'day', rows[rows.length - 1].day), S: S, extra: [] };
  }
  function tile(l, v, s) { statsEl.appendChild(h('div', { class: 'gt' }, [h('div', { class: 'l' }, l), h('div', { class: 'v num' }, v), h('div', { class: 's' }, s)])); }
  function render(anim) {
    [].forEach.call(rangeSeg.children, function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-r') === P.range)); });
    [].forEach.call(tabs.children, function (b) { var on = b.getAttribute('data-m') === P.metric; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    [].forEach.call(viewSeg.children, function (b) { b.setAttribute('aria-pressed', String((b.getAttribute('data-t') === 'table') === P.table)); });
    $('#pp').setAttribute('aria-labelledby', 'pt-' + P.metric);
    clear(statsEl); clear(notesEl); clear(msgEl); clear(legendEl); clear(emptyEl); clear(chartBox); clear(tableBox); clear(srTab); clear(fun); srEl.textContent = '';
    chartBox.hidden = true; tableBox.hidden = true; cur = null;
    var mt = PMET.filter(function (x) { return x.id === P.metric; })[0];
    $('#psub').textContent = mt.sub;
    if (!D) { msgEl.appendChild(loadErr ? h('div', { class: 'empty', style: 'padding:24px 8px' }, [h('p', null, 'The product numbers could not be loaded.'), h('button', { type: 'button', class: 'btn sm', onclick: function () { loadErr = false; load(); } }, 'Try again')]) : h('p', { class: 'mut', style: 'padding:24px 8px' }, loading ? 'Loading the product numbers\u2026' : '')); return; }
    var t = D.totals, a = D.ai, k = a.pricesSet, first = D.funnel[0].people;
    tile('Activated', t.activationPct == null ? '\u2013' : fnum(t.activationPct) + '%', t.matured ? t.activated + ' of ' + t.matured + ' new accounts' : 'No new account is 24 hours old yet');
    tile('Minutes spoken', fnum(t.minutesSpoken), fnum(Math.round(t.talkSeconds / 6) / 10) + ' in talks, ' + fnum(Math.round(t.callSeconds / 6) / 10) + ' in calls');
    tile('Talks per person', t.talksPerPerson == null ? '\u2013' : fnum(t.talksPerPerson), t.talks + ' talks, ' + t.talkPersonDays + ' person-days');
    tile('Calls started / completed', t.callsStarted + ' / ' + t.callsCompleted, t.avgCallSeconds == null ? 'No finished call yet' : 'Average length ' + mmss(t.avgCallSeconds));
    tile('Quiz plays', fnum(t.quizzes), 'Finished quizzes and games');
    tile('AI cost (estimate)', k ? rs(a.costInr) : '\u2013', k ? (a.costPerPersonInr == null ? 'Nobody used AI yet' : rs(a.costPerPersonInr) + ' per person per day of AI use') : a.uses + ' AI uses. Set prices to see cost');
    if (!D.enabled) msgEl.appendChild(h('p', { class: 'fix callout warn', style: 'margin-top:10px' }, ['Product events are switched off on this server (EVENTS_ENABLED=0). Nothing new is being counted.']));
    if (!D.firstDay) { emptyEl.appendChild(chartEmpty('No product numbers yet', 'They appear once people sign in and use the app. Nothing has been recorded so far.')); }
    var vm = vmFor(D), label = mt.label + ', last ' + D.days + ' days';
    vm.aria = 'Chart: ' + label + '. Use the left and right arrow keys to read each day.';
    if (D.firstDay) {
      cur = { vm: vm };
      vm.S.forEach(function (s, i) { if (vm.S.length > 1) legendEl.appendChild(h('span', null, [h('i', { class: 'sw c' + s.c + (i ? ' ln' : '') }), s.name])); });
      srEl.textContent = label + '. ' + vm.S.map(function (s) { var sum = 0; s.vals.forEach(function (v) { sum += v || 0; }); return s.name + ': ' + fnum(Math.round(sum * 10) / 10) + ' in total'; }).join('. ') + '.';
      if (P.table) { tableBox.hidden = false; tableInto(tableBox, vm, ts); } else { chartBox.hidden = false; inst.draw(anim); srTab.appendChild(srTable(vm, label)); }
    }
    notesEl.appendChild(h('p', { class: 'fnote' }, 'Activated means: a new account that had a talk of at least 60 seconds within 24 hours of signing up. Only accounts older than 24 hours are counted.'));
    if (D.firstDay && D.firstDay > D.from) notesEl.appendChild(h('p', { class: 'fnote' }, 'Numbers have been recorded since ' + dShort(D.firstDay) + '. Earlier days are empty, not zero.'));
    if (P.metric === 'cost') notesEl.appendChild(h('p', { class: 'fnote' }, 'AI cost is an estimate: ' + (k ? 'AI uses counted by the server times the prices you set (the same numbers as the System page).' : 'no prices are set, so the chart shows AI uses. Set the AI_COST_*_INR prices to see rupees.')));
    if (D.firstDay && first < 20) notesEl.appendChild(h('p', { class: 'fnote' }, 'Fewer than 20 people so far. Treat percentages as rough.'));
    drawFunnel(D);
  }
  function drawFunnel(d) {
    fun.appendChild(h('h2', { id: 'h-pf' }, 'Onboarding funnel'));
    fun.appendChild(h('p', { class: 'sub' }, 'Different people who reached each screen in the last ' + d.days + ' days, and how many of the people on the step before did not get here.'));
    var top = d.funnel[0].people;
    if (!d.funnel.some(function (f) { return f.people > 0; })) { fun.appendChild(h('p', { class: 'mut', style: 'margin-top:10px' }, 'No one has been counted on these screens yet.')); return; }
    d.funnel.forEach(function (f, i) {
      var w = top ? Math.max(f.people ? 1 : 0, Math.round(f.people / top * 100)) : 0, txt = num(f.people) + ' people' + (f.dropPct == null ? '' : ' \u00B7 ' + fnum(f.dropPct) + '% dropped off');
      fun.appendChild(h('div', { class: 'frow' }, [h('div', null, [h('span', null, (i + 1) + '. ' + STEPN[f.step]), h('span', { class: 'mut num' }, txt)]), h('div', { class: 'fbar', role: 'img', 'aria-label': STEPN[f.step] + ': ' + txt }, h('i', { style: 'width:' + w + '%' }))]));
    });
  }
  var onResize = debounce(function () { if (cur && !P.table && chartBox.clientWidth && Math.abs(chartBox.clientWidth - (chartBox.firstChild ? +chartBox.firstChild.getAttribute('width') : 0)) > 4) inst.draw(false); }, 150);
  window.addEventListener('resize', onResize);
  render(false);
  return { refresh: load, destroy: function () { window.removeEventListener('resize', onResize); } };
}
/* ---------- Grievances (DPDP complaints: answer within the legal limit, aim for 7 days) ---------- */
var GCAT = { privacy: 'Privacy', data_correction: 'Correct my data', data_erasure: 'Delete my data', consent: 'Consent', child: 'Child / parent', safety: 'Safety', billing: 'Billing', other: 'Other' };
var GST = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved', rejected: 'Rejected' };
function pageGrievances(root) {
  var want = 'active', seq = 0;
  var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, [['active', 'Open'], ['overdue', 'Overdue'], ['resolved', 'Resolved'], ['rejected', 'Rejected'], ['all', 'All']].map(function (x) {
    return h('button', { type: 'button', 'data-s': x[0], 'aria-pressed': 'false', onclick: function () { want = x[0]; load(); } }, x[1]);
  }));
  var chips = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:10px' }), list = h('div', { style: 'display:grid;gap:12px;margin-top:14px' });
  root.appendChild(h('section', { class: 'card', 'aria-labelledby': 'h-gv' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-gv' }, 'Grievances'), h('p', { class: 'sub', id: 'gvsub' }, 'Complaints people sent from the app. The oldest due date comes first.')]), seg]), chips, list]));
  function load() {
    var my = ++seq;
    [].forEach.call(seg.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-s') === want)); });
    return call('/api/admin/grievances?status=' + want).then(function (r) { if (my === seq) draw(r.json); });
  }
  function draw(j) {
    clear(chips); clear(list);
    var c = j.counts || {};
    $('#gvsub').textContent = 'Complaints people sent from the app. Answer within ' + j.slaDays + ' days (the law); aim for ' + j.targetDays + '. The oldest due date comes first.';
    chips.appendChild(h('span', { class: 'chip' }, ['Open ', h('b', null, num((c.open || 0) + (c.in_progress || 0)))]));
    chips.appendChild(h('span', { class: 'chip' + (c.pastTarget ? ' warn' : '') }, ['Past 7-day target ', h('b', null, num(c.pastTarget))]));
    chips.appendChild(h('span', { class: 'chip' + (c.overdue ? ' bad' : '') }, ['Overdue ', h('b', null, num(c.overdue))]));
    chips.appendChild(h('span', { class: 'chip' }, ['Resolved ', h('b', null, num(c.resolved))]));
    chips.appendChild(h('span', { class: 'chip' }, ['Anonymised (deleted accounts) ', h('b', null, num(c.anonymised))]));
    if (!j.rows || !j.rows.length) { list.appendChild(emptyBox('Nothing here', want === 'active' ? 'No open complaints. Well done.' : 'No complaints in this list.')); return; }
    j.rows.forEach(function (t) { list.appendChild(ticket(t)); });
  }
  function ticket(t) {
    var open = t.status === 'open' || t.status === 'in_progress';
    var st = h('span', { class: 'badge ' + (t.status === 'resolved' ? 'ok' : t.status === 'rejected' ? 'mute' : t.overdue ? 'bad' : t.pastTarget ? 'warn' : '') }, t.overdue ? 'Overdue' : GST[t.status] || t.status);
    var box = h('div', { style: 'border:1px solid var(--line);border-radius:16px;padding:14px;display:grid;gap:8px' }, [
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, [h('b', { class: 'num' }, t.id), h('span', { class: 'badge mute' }, GCAT[t.category] || t.category), st]),
      h('div', { class: 'mut', style: 'font-size:13px' }, 'Account ' + t.account + ' · sent ' + fDT.format(new Date(t.createdAt)) + ' · due ' + fD.format(new Date(t.dueAt))),
      h('p', { style: 'white-space:pre-wrap;margin:0' }, t.text)]);
    if (t.reply) box.appendChild(h('div', { style: 'background:var(--field);border-radius:12px;padding:10px 12px;white-space:pre-wrap' }, [h('div', { class: 'mut', style: 'font-size:12px;font-weight:700;margin-bottom:4px' }, 'Your reply' + (t.repliedAt ? ' · ' + fDT.format(new Date(t.repliedAt)) : '')), t.reply]));
    if (!open) return box;
    var ta = h('textarea', { class: 'field', maxlength: 2000, 'aria-label': 'Reply to ' + t.id, placeholder: 'Reply to the person. They see it in the app.' });
    function send(status) {
      var r = ta.value.trim();
      if (status !== 'in_progress' && !r && !t.reply) { toast('Write a reply first.', true); ta.focus(); return; }
      var body = { status: status }; if (r) body.reply = r;
      [].forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = true; });
      call('/api/admin/grievances/' + encodeURIComponent(t.id), body).then(function (res) {
        if (res.status === 200) { toast(status === 'in_progress' ? 'Marked in progress' : 'Reply sent: ' + GST[status]); load(); }
        else { toast('Could not save (' + (res.json.error || res.status) + ').', true); [].forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = false; }); }
      }, function (e) { if (!(e && e.handled)) toast('Cannot reach the server.', true); [].forEach.call(box.querySelectorAll('button'), function (b) { b.disabled = false; }); });
    }
    box.appendChild(ta);
    box.appendChild(h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, [
      t.status === 'open' ? h('button', { class: 'btn sm', type: 'button', onclick: function () { send('in_progress'); } }, 'Mark in progress') : null,
      h('button', { class: 'btn sm pri', type: 'button', onclick: function () { send('resolved'); } }, 'Resolve with reply'),
      h('button', { class: 'btn sm', type: 'button', onclick: function () { send('rejected'); } }, 'Reject with reason')]));
    return box;
  }
  return { refresh: load };
}
/* ---------- Learning and Exchange (Adaptive Learning admin: releases, rules, analytics, learners, audit, exchange cases) ---------- */
var LN = '/api/admin/learning/', XN = '/api/admin/exchange/';
function offCard(r, what) {
  var why = r.json && r.json.reason === 'MYSQL_NOT_CONFIGURED' ? 'The MySQL database is not set up on this server.' : r.json && r.json.reason === 'OFF_BY_SWITCH' ? 'This part is switched off (EXCHANGE_ON is not 1).' : r.json && r.json.reason === 'AGE_GATE_REQUIRED' ? 'The age gate must be on with MIN_AGE 18.' : 'The server answered ' + r.status + '.';
  return emptyBox(what + ' is not available', why);
}
function lnTable(heads, rows, opts) {
  opts = opts || {};
  var t = h('table', { class: 'tbl' }, [h('thead', null, h('tr', null, heads.map(function (x) { return h('th', { scope: 'col' }, x); }))), h('tbody', null, rows.map(function (r) { return h('tr', null, r.map(function (c) { return h('td', { class: opts.num ? 'num' : '' }, c); })); }))]);
  return h('div', { class: 'tblwrap', style: 'overflow-x:auto' }, t);
}
function lnSec(title, sub, content) { return h('section', { class: 'card' }, [h('h3', { style: 'margin-bottom:4px' }, title), sub ? h('p', { class: 'sub mut', style: 'margin-bottom:10px' }, sub) : null, content]); }
function lnVal(v) { return v === null || v === undefined ? '–' : typeof v === 'number' ? fnum(v) : Array.isArray(v) ? (v.length ? v.join(', ') : '–') : String(v); }
function lnFail(e) { return failed(null)(e); }
function lnBadge(status) { return h('span', { class: 'badge ' + (status === 'published' ? 'ok' : status === 'reviewed' ? '' : status === 'retired' ? 'mute' : 'warn') }, status); }

function pageLearning(root) {
  var TABS = [['releases', 'Releases'], ['rules', 'Rules'], ['analytics', 'Analytics'], ['learners', 'Learners'], ['audit', 'Audit log']];
  var tab = sget('sessionStorage', 'boloLearnTab') || 'releases', seq = 0, days = 30, prog = '';
  var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Learning section' }, TABS.map(function (x) {
    return h('button', { type: 'button', 'data-s': x[0], 'aria-pressed': 'false', onclick: function () { tab = x[0]; sset('sessionStorage', 'boloLearnTab', tab); load(); } }, x[1]);
  }));
  var body = h('div', { style: 'display:grid;gap:14px;margin-top:14px' });
  root.appendChild(h('section', { class: 'card', 'aria-labelledby': 'h-ln' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-ln' }, 'Learning'), h('p', { class: 'sub' }, 'Learning paths: content releases, rules and how learners move through them. People are shown masked or not at all.')]), seg]), body]));
  function load() {
    var my = ++seq;
    [].forEach.call(seg.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-s') === tab)); });
    var fn = { releases: drawReleases, rules: drawRules, analytics: drawAnalytics, learners: drawLearners, audit: drawAudit }[tab] || drawReleases;
    return fn(function () { return my === seq; });
  }
  function put(nodes) { clear(body); nodes.forEach(function (n) { if (n) body.appendChild(n); }); }

  /* ---- releases ---- */
  function drawReleases(live) {
    return Promise.all([call(LN + 'releases'), call(LN + 'overview'), call(LN + 'content')]).then(function (rs) {
      if (!live()) return;
      if (rs[0].status === 404) { put([offCard(rs[0], 'Learning')]); return; }
      var o = rs[1].json, c = rs[2].json, rel = rs[0].json.releases || [];
      var sw = o.switches || {};
      var chips = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, [
        h('span', { class: 'chip' }, ['Paths started ', h('b', null, num(o.enrollmentsTotal))]), h('span', { class: 'chip' }, ['Learning today ', h('b', null, num(o.activeToday))]),
        h('span', { class: 'chip' }, ['Finished ', h('b', null, o.completionShare === null ? '–' : fnum(o.completionShare) + '%')]),
        h('span', { class: 'chip' }, ['Programs ', h('b', null, sw.programs && sw.programs.on ? 'on' : 'off')]),
        h('span', { class: 'chip' }, ['Learner profile ', h('b', null, sw.learner && sw.learner.on ? 'on' : 'off')]),
        h('span', { class: 'chip' }, ['Camera ', h('b', null, sw.vision && sw.vision.on ? (sw.vision.provider === 'ready' ? 'ready' : 'pending') : 'off')]),
        h('span', { class: 'chip' }, ['Exchange ', h('b', null, sw.exchange && sw.exchange.on ? 'on' : 'off')])]);
      var rows = rel.map(function (r) {
        var acts = h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px' });
        function act(label, cls, fn) { acts.appendChild(h('button', { class: 'btn sm ' + cls, type: 'button', onclick: fn }, label)); }
        act('Check', '', function () { check(r); });
        if (r.status === 'draft') act('Mark reviewed', '', function () { move(r, 'reviewed', 'Mark this release as reviewed?', 'Mark reviewed'); });
        if (r.status === 'reviewed') act('Publish', 'pri', function () { move(r, 'published', 'Publish release ' + r.releaseNo + ' of ' + r.program + ' (' + r.language + ')? Learners who start from now use it. Anyone already learning keeps their own release.', 'Publish'); });
        if (r.status === 'published') { act('Roll back', 'bad', function () { rollback(r); }); act('Retire', '', function () { move(r, 'retired', 'Retire this release? Nobody new can start it.', 'Retire'); }); }
        return [r.language + ' / ' + r.program, '#' + r.releaseNo, lnBadge(r.status), r.reportOk === null ? 'not checked' : r.reportOk ? 'passed' : 'failed', num(r.enrolled), acts];
      });
      var stored = [
        ['Programs', (c.programs || []).map(function (p) { return p.code + ' v' + p.version + ' (' + p.status + ')'; }).join(', ') || '–', num((c.programs || []).length)],
        ['Topic units', (c.units || []).slice(0, 6).map(function (u) { return u.code + ' v' + u.version; }).join(', ') + ((c.units || []).length > 6 ? ' ...' : ''), num((c.units || []).length)],
        ['Day cards', (c.days || []).map(function (d) { return d.program + ' v' + d.version + ': ' + d.cards; }).join(', ') || '–', num((c.days || []).reduce(function (a, d) { return a + d.cards; }, 0))],
        ['Assessment items', (c.bank || []).map(function (b) { return 'v' + b.version + ' ' + b.language + ': ' + b.items; }).join(', ') || '–', num((c.bank || []).reduce(function (a, b) { return a + b.items; }, 0))]];
      put([lnSec('Status', 'Switches come from the server settings. The numbers are counts only.', chips),
        lnSec('Content releases', 'A release is one fixed set of lessons for one language and one path. Check it, review it, then publish it. Publishing needs a passing check.', rel.length ? lnTable(['Path', 'Release', 'Status', 'Check', 'Learners on it', 'Actions'], rows) : emptyBox('No releases yet', 'Seed the content first (node server/learning/tools/seed-content.mjs).')),
        lnSec('Stored content', 'What the database holds. Nothing here can be edited: a change is a new version.', lnTable(['Kind', 'What', 'Count'], stored))]);
    });
  }
  function done(okText) { return function (res) { if (res.status === 200) { toast(okText); load(); } else { toast('Could not do that (' + (res.json.error || res.status) + ').', true); } }; }
  function check(r) {
    call(LN + 'content/validate', { lang: r.language, releaseId: r.id }).then(function (res) {
      if (res.status !== 200) { toast('Check failed to run (' + (res.json.error || res.status) + ').', true); return; }
      if (res.json.ok) { toast('Check passed'); load(); return; }
      var items = (res.json.failures || []).slice(0, 25).map(function (f) { return h('li', null, f.rule + ' ' + f.file + ' ' + f.path + ': ' + f.msg); });
      var L = openLayer('dialog', 'chT', h('div', { class: 'dlg' }, [h('h2', { id: 'chT' }, 'Check found ' + num(res.json.count) + ' problem(s)'), h('ul', { style: 'max-height:50vh;overflow:auto;padding-left:18px;display:grid;gap:4px' }, items), h('div', { class: 'btns' }, h('button', { class: 'btn pri', type: 'button', 'data-autofocus': '', onclick: function () { L.close(); } }, 'Close'))]), load);
    }, lnFail);
  }
  function move(r, to, text, yes) { confirmBox(yes + '?', text, yes, to === 'retired').then(function (ok) { if (ok) call(LN + 'releases/' + r.id + '/status', { to: to }).then(done('Release ' + to), lnFail); }); }
  function rollback(r) { confirmBox('Roll back?', 'Release ' + r.releaseNo + ' is retired and the release published before it is published again. Learners keep their own release.', 'Roll back', true).then(function (ok) { if (ok) call(LN + 'releases/' + r.id + '/rollback', {}).then(done('Rolled back'), lnFail); }); }

  /* ---- rules ---- */
  function drawRules(live) {
    return call(LN + 'rules').then(function (r) {
      if (!live()) return;
      if (r.status === 404) { put([offCard(r, 'Learning')]); return; }
      var j = r.json;
      var rows = (j.editable || []).map(function (e) {
        var inp = h('input', { class: 'field', type: 'number', step: 'any', min: e.min, max: e.max, value: String(e.value), 'aria-label': e.key, style: 'min-height:40px;width:110px' });
        var acts = h('div', { style: 'display:flex;gap:6px' }, [h('button', { class: 'btn sm pri', type: 'button', onclick: function () {
          var v = Number(inp.value); if (inp.value === '' || !isFinite(v)) { toast('Type a number.', true); return; }
          call(LN + 'rules', { key: e.key, value: v }).then(function (res) { if (res.status === 200) { toast('Saved ' + e.key); load(); } else toast('Not saved (' + (res.json.error || res.status) + (res.json.message ? ': ' + res.json.message : '') + ').', true); }, lnFail);
        } }, 'Save')]);
        if (e.overridden) acts.appendChild(h('button', { class: 'btn sm', type: 'button', onclick: function () { call(LN + 'rules/reset', { key: e.key }).then(function (res) { if (res.status === 200) { toast('Back to the file value'); load(); } else toast('Could not reset (' + (res.json.error || res.status) + ').', true); }, lnFail); } }, 'Reset'));
        return [h('span', { style: 'font-family:ui-monospace,monospace;font-size:13px' }, e.key), inp, fnum(e.default), fnum(e.min) + ' to ' + fnum(e.max), e.overridden ? h('span', { class: 'badge warn' }, 'changed') : h('span', { class: 'badge mute' }, 'file value'), acts];
      });
      put([lnSec('Rule numbers', 'Only these numbers can be changed, each inside its range. The next lesson plan uses the new number. Every change is written to the audit log.', lnTable(['Rule', 'Value', 'File value', 'Allowed', 'State', ''], rows))]);
    });
  }

  /* ---- analytics ---- */
  function drawAnalytics(live) {
    var to = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), from = addDays(to, -(days - 1));
    var ctl = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center' }, [
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, [7, 30, 90].map(function (d) { return h('button', { type: 'button', 'aria-pressed': String(days === d), onclick: function () { days = d; load(); } }, d + ' days'); })),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Path' }, [['', 'All paths'], ['p20', '20 days'], ['p30', '30 days'], ['p45', '45 days']].map(function (x) { return h('button', { type: 'button', 'aria-pressed': String(prog === x[0]), onclick: function () { prog = x[0]; load(); } }, x[1]); }))]);
    return call(LN + 'analytics?from=' + from + '&to=' + to + (prog ? '&program=' + prog : '')).then(function (r) {
      if (!live()) return;
      if (r.status === 404) { put([offCard(r, 'Learning')]); return; }
      if (r.status !== 200) { put([ctl, emptyBox('Could not load', 'The server answered ' + (r.json.error || r.status) + '.')]); return; }
      var a = r.json, out = [ctl, h('p', { class: 'mut', style: 'font-size:13px' }, 'India days ' + a.from + ' to ' + a.to + '. A group with fewer than 5 learners shows <5, so nobody can be picked out.')];
      function T(title, sub, heads, rows) { out.push(lnSec(title, sub, rows.length ? lnTable(heads, rows, { num: true }) : h('p', { class: 'mut' }, 'Nothing yet in this period.'))); }
      var f = a.funnel || {}, fa = f.assessments || {};
      T('Funnel', 'How many learners reach each step. Starting level check: ' + lnVal(fa.assessmentsStarted) + ' started, ' + lnVal(fa.assessmentsScored) + ' scored.', ['Path', 'Learners', 'Paths started', 'Day 1 started', 'Day 1 done', 'Week 1 done', 'Finished'], (f.byProgram || []).map(function (x) { return [x.program, lnVal(x.learners), lnVal(x.enrollments), lnVal(x.day1Started), lnVal(x.day1Done), lnVal(x.week1Done), lnVal(x.completed)]; }));
      T('Completion', 'Of the paths that ended (finished, stopped or switched).', ['Path', 'Ended', 'Finished', 'Rate %'], (a.completionRate || []).map(function (x) { return [x.program, lnVal(x.ended), lnVal(x.completed), lnVal(x.ratePct)]; }));
      T('Where learners stop', 'Per day of the path.', ['Path', 'Day', 'Started', 'Done'], (a.dropOffByDay || []).slice(0, 200).map(function (x) { return [x.program, x.dayNo, lnVal(x.started), lnVal(x.done)]; }));
      T('Milestone results', 'Attempts and pass rate.', ['Path', 'Milestone', 'Attempts', 'Pass %', 'Median tries'], (a.milestonePass || []).map(function (x) { return [x.program, x.key, lnVal(x.attempts), lnVal(x.passRate), lnVal(x.medianAttempts)]; }));
      T('Gate status', 'Where each gate stands.', ['Path', 'Milestone', 'Status', 'Count'], (a.milestoneResults || []).map(function (x) { return [x.program, x.key, x.status, lnVal(x.count)]; }));
      T('Rules that changed plans', '', ['Rule', 'Times', 'Learners'], (a.adaptation || []).map(function (x) { return [x.ruleKey, lnVal(x.fired), lnVal(x.learnersAffected)]; }));
      T('Catch-up', 'Option chosen, and how far behind learners were.', ['Option', 'Count'], (a.catchup || []).map(function (x) { return [x.option, lnVal(x.count)]; }).concat((a.behindDistribution || []).map(function (x) { return ['behind ' + x.behind + ' days', lnVal(x.count)]; })));
      T('Path switches', '', ['From', 'To', 'Count'], (a.switches || []).map(function (x) { return [x.from, x.to, lnVal(x.count)]; }));
      T('Skill change', 'Median change between the first and last score of a path.', ['Path', 'Skill', 'Median change'], (a.skillChange || []).map(function (x) { return [x.program, x.skill, lnVal(x.medianDelta)]; }));
      T('Lesson minutes', '', ['Path', 'Days', 'Average minutes'], (a.lessonMinutes || []).map(function (x) { return [x.program, lnVal(x.days), lnVal(x.avgMinutes)]; }));
      var ai = (a.aiUsage || {}).overall || {};
      T('AI use', 'Tutor blocks that fell back to the library, and failed scoring.', ['Measure', 'Value'], [['Tutor blocks', lnVal(ai.tutorBlocks)], ['Fell back %', lnVal(ai.degradedShare)], ['Scoring failed %', lnVal(ai.rubricFailShare)]].concat(((a.aiUsage || {}).lessonCallsPerDay || []).slice(-14).map(function (x) { return ['Calls ' + x.day, lnVal(x.calls)]; })));
      T('Content quality', 'Average result per unit, and the items learners miss most.', ['Unit', 'Learners', 'Day mastery', 'Item accuracy %', 'Weakest items'], (a.contentQuality || []).map(function (x) { return [x.unit, lnVal(x.learners), lnVal(x.avgDayMastery), lnVal(x.avgItemAccuracy), lnVal(x.weakestItems)]; }));
      var cam = a.vision || {}, vs = cam.scans || {};
      T('Camera', 'Scans that worked and questions asked. Questions are kept for 90 days. Errors and Neurons are on the Cloudflare dashboard.', ['Measure', 'Value'], [['Scans', lnVal(vs.count)], ['Questions', lnVal(cam.questions)]]);
      T('Camera: refused photos', 'By type. No photo and no name is kept.', ['Type', 'Times', 'Learners'], (cam.blocked || []).map(function (x) { return [x.category, lnVal(x.count), lnVal(x.learners)]; }));
      T('Camera: words reported wrong', 'The 20 most reported, all time.', ['Word', 'Language', 'Category', 'Reports'], (cam.wrongWords || []).map(function (x) { return [x.word, x.lang, x.category, lnVal(x.reports)]; }));
      var x = a.exchange || {}, xs = x.sessions || {};
      T('Exchange', 'Practice calls between learners.', ['Measure', 'Value'], [['Profiles switched on', lnVal(x.profilesEnabled)], ['Sessions', lnVal(xs.count)], ['Average minutes', lnVal(xs.avgMinutes)], ['Average rating', lnVal((x.avgRating || {}).rating)], ['Reports per 100 sessions', lnVal(x.reportsPer100)]].concat((x.invitationsByStatus || []).map(function (i) { return ['Invitations ' + i.status, lnVal(i.count)]; })));
      put(out);
    });
  }

  /* ---- learners ---- */
  function drawLearners() {
    var list = h('div', { style: 'display:grid;gap:10px' });
    var sb = searchBox('Last digits of the number', 'Last 3 to 6 digits', function (v) { go(v); });
    function go(v) {
      var qs = v && /^\d{3,6}$/.test(v) ? '&suffix=' + v : '';
      call(LN + 'learners?limit=50' + qs).then(function (r) {
        clear(list);
        if (r.status === 404) { list.appendChild(offCard(r, 'Learning')); return; }
        var rows = r.json.learners || [];
        if (!rows.length) { list.appendChild(emptyBox('No learners found', 'Nobody has started a path yet, or no number ends with these digits.')); return; }
        list.appendChild(lnTable(['Number', 'Path', 'Status', 'Started', 'Days done', ''], rows.map(function (x) { return [x.mobile, x.program + ' (' + x.lang + ')', x.status, x.startedOn, x.daysDone + ' / ' + x.daysTotal, h('button', { class: 'btn sm', type: 'button', onclick: function () { show(x.enrollmentId); } }, 'Open')]; })));
      }, lnFail);
    }
    function show(id) {
      call(LN + 'learners/' + id).then(function (r) {
        if (r.status !== 200) { toast('Could not open (' + (r.json.error || r.status) + ').', true); return; }
        var e = r.json.enrollment, L;
        L = openLayer('drawer', 'lnT', h('div', { style: 'display:grid;gap:12px;padding:6px' }, [
          h('div', { style: 'display:flex;align-items:center;gap:8px' }, [h('h2', { id: 'lnT', style: 'flex:1' }, 'Path ' + e.id + ' · ' + e.program), h('button', { class: 'btn icon', type: 'button', 'data-autofocus': '', 'aria-label': 'Close', onclick: function () { L.close(); } }, icon('x', 18))]),
          h('p', { class: 'mut' }, e.mobile + ' · ' + e.status + ' · started ' + e.startedOn + ' · planned end ' + e.plannedEnd + ' · ' + e.daysDone + ' of ' + e.daysTotal + ' days done'),
          lnTable(['Seq', 'Day', 'Type', 'State', 'Date', 'Minutes'], (r.json.days || []).map(function (d) { return [d.seq, d.dayNo === null ? '–' : d.dayNo, d.type, d.state, d.plannedOn, d.seconds ? Math.round(d.seconds / 60) : '–']; })),
          (r.json.gates || []).length ? lnTable(['Milestone', 'Day', 'Type', 'Status', 'Tries'], r.json.gates.map(function (g) { return [g.key, g.dayNo, g.type, g.status, g.attempts]; })) : null,
          (r.json.adjustments || []).length ? lnTable(['Rule', 'Reason', 'When'], r.json.adjustments.map(function (a2) { return [a2.rule, a2.reason, dt(a2.at)]; })) : null]));
      }, lnFail);
    }
    put([lnSec('Learners', 'Lookup for support. The number is masked. There is no speech and no photo here.', h('div', { style: 'display:grid;gap:12px' }, [sb[0], list]))]);
    go('');
    return Promise.resolve();
  }

  /* ---- audit ---- */
  function drawAudit(live) {
    return call(LN + 'audit').then(function (r) {
      if (!live()) return;
      if (r.status === 404) { put([offCard(r, 'Learning')]); return; }
      var rows = (r.json.audit || []).map(function (x) { var d = JSON.stringify(x.detail || {}); return [dt(x.at), x.action, x.target, d.length > 140 ? d.slice(0, 140) + '...' : d]; });
      put([lnSec('Audit log', 'The latest 200 changes made here. No numbers of people are written to it.', rows.length ? lnTable(['When', 'What', 'Target', 'Details'], rows) : h('p', { class: 'mut' }, 'No changes yet.'))]);
    });
  }
  return { refresh: load };
}

var XST = { open: 'Open', in_review: 'In review', actioned: 'Actioned', dismissed: 'Dismissed', appealed: 'Appealed', appeal_upheld: 'Appeal upheld', appeal_denied: 'Appeal denied', appeal_rejected: 'Appeal denied' };
function pageExchange(root) {
  var tab = 'cases', want = 'open', seq = 0;
  var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Exchange section' }, [['cases', 'Cases'], ['overview', 'Overview']].map(function (x) {
    return h('button', { type: 'button', 'data-s': x[0], 'aria-pressed': 'false', onclick: function () { tab = x[0]; load(); } }, x[1]);
  }));
  var body = h('div', { style: 'display:grid;gap:14px;margin-top:14px' });
  root.appendChild(h('section', { class: 'card', 'aria-labelledby': 'h-ex' }, [h('div', { class: 'chead' }, [h('div', { style: 'flex:1;min-width:0' }, [h('h2', { id: 'h-ex' }, 'Exchange'), h('p', { class: 'sub' }, 'Reports from practice calls between learners. A decision here changes the case and the person’s account together.')]), seg]), body]));
  function put(nodes) { clear(body); nodes.forEach(function (n) { if (n) body.appendChild(n); }); }
  function load() {
    var my = ++seq;
    [].forEach.call(seg.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-s') === tab)); });
    return (tab === 'cases' ? cases(function () { return my === seq; }) : overview(function () { return my === seq; }));
  }
  function overview(live) {
    return call(XN + 'overview').then(function (r) {
      if (!live()) return;
      if (r.status === 404) { put([offCard(r, 'Exchange')]); return; }
      var j = r.json;
      var rows = [['Profiles switched on', num(j.profilesEnabled)], ['Paused', num(j.profilesPaused)], ['Sessions', num(j.sessions)], ['Average minutes', lnVal(j.avgMinutes)], ['Average rating', lnVal(j.avgRating)], ['Cases', num(j.cases)], ['Cases waiting', num(j.casesPending)], ['Reports per 100 sessions', lnVal(j.reportsPer100)]].concat(Object.keys(j.invitationsByStatus || {}).map(function (k) { return ['Invitations ' + k, num(j.invitationsByStatus[k])]; }));
      put([lnSec('Overview', 'Counts only.', lnTable(['Measure', 'Value'], rows)),
        lnSec('Sessions per day', 'Last 14 days.', (j.sessionsPerDay || []).length ? lnTable(['Day', 'Sessions'], j.sessionsPerDay.map(function (d) { return [d.day, num(d.sessions)]; })) : h('p', { class: 'mut' }, 'No sessions yet.'))]);
    });
  }
  function cases(live) {
    var filt = h('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, [['open', 'Open'], ['in_review', 'In review'], ['appealed', 'Appealed'], ['actioned', 'Actioned'], ['dismissed', 'Dismissed'], ['', 'All']].map(function (x) {
      return h('button', { type: 'button', 'aria-pressed': String(want === x[0]), onclick: function () { want = x[0]; load(); } }, x[1]);
    }));
    return call(XN + 'cases?limit=100' + (want ? '&status=' + want : '')).then(function (r) {
      if (!live()) return;
      if (r.status === 404) { put([offCard(r, 'Exchange')]); return; }
      var rows = r.json.cases || [];
      var list = rows.length ? lnTable(['Case', 'Reason', 'Reported person', 'Status', 'Opened', ''], rows.map(function (c) {
        var who = c.reported.known ? c.reported.username + ' · ' + c.reported.mobile + ' · strikes ' + c.reported.strikes + (c.reported.banned ? ' · banned' : c.reported.suspendedUntil ? ' · paused' : '') : c.reported.uid + ' (account gone)';
        return ['#' + c.id, reasonName(c.reason) + (c.severity >= 3 ? ' (high)' : ''), who, h('span', { class: 'badge ' + (c.status === 'open' ? 'warn' : c.status === 'appealed' ? 'bad' : 'mute') }, XST[c.status] || c.status), dt(c.openedAt), h('button', { class: 'btn sm', type: 'button', onclick: function () { open(c.id); } }, 'Open')];
      })) : emptyBox('No cases here', 'Nothing to review in this list.');
      put([filt, list]);
    });
  }
  function open(id) {
    call(XN + 'cases/' + id).then(function (r) {
      if (r.status !== 200) { toast('Could not open (' + (r.json.error || r.status) + ').', true); return; }
      var c = r.json.case, ev = r.json.events || [];
      var note = h('textarea', { class: 'field', maxlength: 300, 'aria-label': 'Note', placeholder: 'A short note (saved with the decision).' });
      var L;
      function send(action, danger, label) {
        var go = function () { call(XN + 'cases/' + id + '/action', { action: action, note: note.value.trim() }).then(function (res) { if (res.status === 200) { toast(label); L.close(); load(); } else toast('Not done (' + (res.json.error || res.status) + ').', true); }, lnFail); };
        if (danger) confirmBox(label + '?', 'This changes the person’s account now.', label, true).then(function (ok) { if (ok) go(); }); else go();
      }
      function btn(label, action, cls, danger) { return h('button', { class: 'btn sm ' + cls, type: 'button', onclick: function () { send(action, danger, label); } }, label); }
      var appealed = c.status === 'appealed', openCase = c.status === 'open' || c.status === 'in_review';
      var buttons = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, [btn('Add note', 'note', '', false)]);
      if (openCase) [['Warn', 'warning', '', false], ['Pause 24 hours', 'suspend_24h', '', true], ['Pause 7 days', 'suspend_7d', '', true], ['Ban', 'ban', 'bad', true], ['Dismiss', 'dismiss', 'ok', false]].forEach(function (x) { buttons.appendChild(btn(x[0], x[1], x[2], x[3])); });
      if (appealed) { buttons.appendChild(btn('Uphold appeal', 'uphold_appeal', 'ok', true)); buttons.appendChild(btn('Reject appeal', 'reject_appeal', 'bad', false)); }
      var ev0 = c.evidence || {};
      L = openLayer('drawer', 'xcT', h('div', { style: 'display:grid;gap:12px;padding:6px' }, [
        h('div', { style: 'display:flex;align-items:center;gap:8px' }, [h('h2', { id: 'xcT', style: 'flex:1' }, 'Case #' + c.id + ' · ' + reasonName(c.reason)), h('button', { class: 'btn icon', type: 'button', 'data-autofocus': '', 'aria-label': 'Close', onclick: function () { L.close(); } }, icon('x', 18))]),
        h('p', { class: 'mut' }, (XST[c.status] || c.status) + ' · opened ' + dt(c.openedAt) + (c.action ? ' · action ' + c.action : '')),
        h('div', { style: 'border:1px solid var(--line);border-radius:14px;padding:12px;display:grid;gap:4px' }, [
          h('b', null, c.reported.known ? c.reported.username + ' (' + c.reported.mobile + ')' : 'Reported person: ' + c.reported.uid), h('span', { class: 'mut' }, 'Strikes ' + (c.reported.strikes || 0) + ' · cases against this person ' + (r.json.history ? r.json.history.casesAgainst : 0)),
          h('span', { class: 'mut' }, callLen(ev0.callSeconds || 0) + (ev0.callDate ? ' · ' + ev0.callDate : '')), ev0.note ? h('p', { style: 'white-space:pre-wrap;margin:4px 0 0' }, 'Reporter wrote: ' + ev0.note) : null]),
        h('div', null, [h('div', { class: 'mut', style: 'font-weight:650;margin-bottom:6px' }, 'History'), h('ul', { style: 'padding-left:18px;display:grid;gap:4px;margin:0' }, ev.map(function (e) { var t = e.detail && (e.detail.text || e.detail.action || e.detail.to || e.detail.reason) || ''; return h('li', null, dt(e.at) + ' · ' + e.kind + ' (' + e.actor + ')' + (t ? ': ' + t : '')); }))]),
        note, buttons]));
    }, lnFail);
  }
  return { refresh: load };
}
var PAGES = { overview: pageOverview, reports: pageReports, people: pagePeople, activity: pageActivity, product: pageProduct, grievances: pageGrievances, learning: pageLearning, exchange: pageExchange, system: pageSystem };
boot();
})();
</script>
</body></html>`;
