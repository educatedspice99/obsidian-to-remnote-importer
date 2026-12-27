export default `
.obsidian-importer { --oi-accent:#7154d5; --oi-surface:var(--rn-clr-background-primary,#fff); --oi-soft:var(--rn-clr-background-secondary,#f5f4f9); --oi-ink:var(--rn-clr-content-primary,#272435); --oi-muted:var(--rn-clr-content-secondary,#706c80); --oi-line:color-mix(in srgb,var(--oi-ink) 13%,transparent); box-sizing:border-box; width:100%; height:640px; max-height:100dvh; overflow:auto; padding:24px; background:var(--oi-surface); color:var(--oi-ink); font:14px/1.5 system-ui,sans-serif; }
.obsidian-importer * { box-sizing:border-box; }
.obsidian-importer h1 { margin:0; font-size:23px; font-weight:730; letter-spacing:-.7px; line-height:1.25; }
.obsidian-importer h2 { margin:0; font-size:15px; font-weight:670; }
.obsidian-importer p { margin:7px 0; }
.oi-header { display:flex; align-items:center; gap:13px; margin-bottom:24px; }
.oi-mark { display:grid; place-items:center; width:44px; height:44px; flex-shrink:0; border:1px solid color-mix(in srgb,var(--oi-accent) 30%,transparent); border-radius:14px; color:var(--oi-accent); background:color-mix(in srgb,var(--oi-accent) 9%,var(--oi-surface)); }
.oi-header p,.oi-muted { color:var(--oi-muted); font-size:12px; }
.oi-header p { margin:3px 0 0; }
.oi-version { margin-left:auto; padding:3px 8px; border:1px solid var(--oi-line); border-radius:20px; font-size:11px; color:var(--oi-muted); }
.obsidian-importer fieldset { min-width:0; margin:0 0 15px; padding:17px; border:1px solid var(--oi-line); border-radius:13px; }
.obsidian-importer legend { padding:0 6px; margin-left:-6px; font-size:13px; font-weight:650; }
.oi-step { display:inline-grid; place-items:center; width:21px; height:21px; margin-right:7px; border-radius:50%; background:var(--oi-soft); color:var(--oi-muted); font-size:11px; }
.oi-modes { display:grid; grid-template-columns:1fr 1fr; gap:9px; margin-bottom:13px; }
.oi-mode { position:relative; display:flex; align-items:center; gap:9px; padding:11px; border:1px solid var(--oi-line); border-radius:9px; cursor:pointer; }
.oi-mode input { margin:0; accent-color:var(--oi-accent); }
.oi-mode.active { border-color:var(--oi-accent); background:color-mix(in srgb,var(--oi-accent) 6%,var(--oi-surface)); }
.oi-mode strong { display:block; font-size:13px; font-weight:600; }
.oi-mode small { display:block; color:var(--oi-muted); font-size:11px; }
.oi-file-row { display:flex; align-items:center; gap:12px; padding:12px; border:1px dashed var(--oi-line); border-radius:9px; background:var(--oi-soft); }
.oi-file-info { min-width:0; }
.oi-file-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; font-weight:600; }
.obsidian-importer button { font:inherit; border:1px solid var(--oi-line); border-radius:8px; padding:8px 13px; color:var(--oi-ink); background:var(--oi-surface); cursor:pointer; font-size:12px; font-weight:600; flex-shrink:0; }
.obsidian-importer button:hover:not(:disabled) { border-color:var(--oi-accent); }
.obsidian-importer button:disabled { opacity:.5; cursor:default; }
.obsidian-importer :is(button,select,input):focus-visible,.obsidian-importer summary:focus-visible { outline:2px solid var(--oi-accent); outline-offset:3px; }
.obsidian-importer fieldset:disabled .oi-mode { cursor:default; }
.oi-options { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
.oi-label { display:block; margin:0 0 5px; font-size:12px; font-weight:600; }
.oi-toggle { display:flex; align-items:center; gap:9px; min-height:37px; padding:7px 9px; border:1px solid var(--oi-line); border-radius:7px; cursor:pointer; font-size:12px; }
.oi-toggle input { width:16px; height:16px; margin:0; flex-shrink:0; accent-color:var(--oi-accent); }
.oi-toggle:focus-within { outline:2px solid var(--oi-accent); outline-offset:3px; }
.obsidian-importer select,.obsidian-importer input[type=text] { width:100%; min-width:0; height:37px; padding:7px 9px; border:1px solid var(--oi-line); border-radius:7px; font:inherit; font-size:12px; background:var(--oi-surface); color:var(--oi-ink); }
.oi-hint { display:block; margin-top:5px; color:var(--oi-muted); font-size:11px; line-height:1.5; }
.obsidian-importer details { border-top:1px solid var(--oi-line); padding-top:11px; margin-top:12px; }
.obsidian-importer summary { cursor:pointer; font-size:12px; font-weight:570; }
.oi-names { margin-top:12px; }
.oi-apply { margin-top:10px; display:flex; align-items:center; gap:10px; }
.oi-review { margin:17px 0; padding:17px; border:1px solid color-mix(in srgb,var(--oi-accent) 28%,var(--oi-line)); border-radius:13px; background:linear-gradient(125deg,color-mix(in srgb,var(--oi-accent) 5%,var(--oi-surface)),var(--oi-surface)); }
.oi-destination { display:flex; align-items:center; justify-content:space-between; gap:14px; }
.oi-destination strong { display:block; overflow-wrap:anywhere; font-size:14px; }
.oi-eyebrow { color:var(--oi-muted); text-transform:uppercase; letter-spacing:1px; font-size:10px; font-weight:650; }
.obsidian-importer .oi-primary { border-color:var(--oi-accent); background:var(--oi-accent); color:#fff; padding:10px 18px; font-size:13px; }
.oi-stats { display:flex; flex-wrap:wrap; gap:6px; margin:13px 0; }
.oi-chip { padding:4px 9px; border-radius:6px; font-size:11px; background:var(--oi-soft); }
.oi-chip.warn { color:#9d640b; background:#e7a63720; }
.oi-warning { padding:10px; border-radius:8px; background:#e7a63716; font-size:12px; }
.oi-warning label { display:flex; align-items:flex-start; gap:7px; margin-top:7px; }
.oi-warning input { margin-top:4px; accent-color:var(--oi-accent); }
.oi-status { padding:11px 13px; margin-bottom:17px; border:1px solid var(--oi-line); border-radius:9px; font-size:12px; overflow-wrap:anywhere; background:var(--oi-soft); }
.oi-status.busy { border-color:var(--oi-accent); }
.oi-status.error { color:var(--rn-clr-red,#b84348); border-color:currentColor; }
.oi-status.success { border-color:#39966b; }
.oi-progress { height:3px; overflow:hidden; border-radius:3px; margin-top:9px; background:color-mix(in srgb,var(--oi-accent) 14%,transparent); }
.oi-progress::after { content:''; display:block; width:35%; height:100%; background:var(--oi-accent); animation:oi-progress 1.5s ease-in-out infinite alternate; }
@keyframes oi-progress { to { transform:translateX(180%); } }
.oi-property { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px; padding:7px 0; border-bottom:1px solid var(--oi-line); font-size:12px; }
.oi-property span:last-child { color:var(--oi-muted); font-size:11px; }
.obsidian-importer ul { padding-left:19px; font-size:12px; }
.obsidian-importer li { margin:6px 0; overflow-wrap:anywhere; }
.obsidian-importer pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:250px; overflow:auto; padding:12px; border-radius:7px; background:var(--oi-soft); font-size:11px; }
.oi-footer { margin-top:18px; color:var(--oi-muted); font-size:11px; }
.oi-footer details { margin-top:8px; }
.oi-footer summary { font-size:11px; }
@media(max-width:520px) { .obsidian-importer { padding:16px; } .oi-options { grid-template-columns:1fr; gap:12px; } .oi-header { gap:10px; } .obsidian-importer h1 { font-size:20px; } .oi-destination { align-items:flex-start; flex-direction:column; } .oi-destination button { width:100%; } .oi-version { display:none; } }
@media(prefers-color-scheme:dark) { .obsidian-importer { --oi-surface:var(--rn-clr-background-primary,#202127); --oi-soft:var(--rn-clr-background-secondary,#292a33); --oi-ink:var(--rn-clr-content-primary,#eeedf5); --oi-muted:var(--rn-clr-content-secondary,#aaa7b9); } .oi-chip.warn { color:#edc16f; } }
@media(prefers-reduced-motion:reduce) { .oi-progress::after { animation:none; width:100%; opacity:.5; } }
`;
