/* DEV only. Opt-in diagnostics for the native "Οδηγίες Ιατρού" medication screen.
 * No generated requests, form submission, replay, or automatic download.
 */
(function () {
    'use strict';
    if (window !== window.top) return;
    const A = window.Asklipios, T = A?.orderTrace;
    const version = '0.18.0-dev.12';
    if (T?.version !== '0.18.0-dev.11' || A.orderRecorder) return;
    const root = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const KEY = 'asklipiosDevOrders11';
    const TTL = 15 * 60 * 1000, MAX = 1800, SIZE = 850000;
    const safely = fn => { try { return fn(); } catch { return undefined; } };
    const clamp = (n, max) => Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : 0;
    const privateRoute = path => /^\/(?:nursing|care)\/|^\/accountability\/diagnosis\//.test(path);
    const status = n => Number.isInteger(n) && n >= 100 && n <= 599 ? n : 0;
    const editor = '/accountability/accountability-orders';
    const createOrder = editor + '/:id/create-order';

    // The returned instructions and the following list use different field
    // names. Match only within one order in this editor. Identifiers remain
    // in the short-lived closure, never in the tab snapshot or event stream.
    function readback() {
        const id = v => (typeof v === 'string' || Number.isSafeInteger(v)) && /^[1-9]\d{0,18}$/.test(String(v)) ? String(v) : '';
        let pending;
        return function compare(call, data) {
            if (call.path === createOrder && call.method === 'POST') {
                if (pending && call.ref < pending.ref) return;
                pending = null;
                const items = data?.instructions;
                if (!Array.isArray(items) || !items.length || items.length > 200) return;
                const order = id(items[0]?.orderId);
                if (!order || items.some(i => id(i?.orderId) !== order)) return;
                const wanted = new Set(items.map(i => id(i.medicationInstructionId)));
                if (!wanted.has('')) pending = {order,wanted,ref:call.ref,time:call.time};
                return;
            }
            if (!pending || call.path !== editor || call.method !== 'GET' || call.ref <= pending.ref) return;
            if (call.time - pending.time > 120000) { pending = null; return; }
            if (!Array.isArray(data)) return;
            const {order,wanted,ref} = pending;
            const rows = data.filter(row => id(row?.order_id) === order);
            if (rows.length !== 1) return;
            pending = null;
            const row = rows[0], groups = row.medication_instructions;
            const check = {createRequest:ref,expected:wanted.size,matched:null,
                textGroups:Array.isArray(row.text_instructions) ? row.text_instructions.length : null};
            if (!Array.isArray(groups) || groups.some(g => !Array.isArray(g?.instructions))) return check;
            const found = new Set();
            for (const group of groups) for (const item of group.instructions) {
                const key = id(item?.medication_instruction_id);
                if (!key || id(item?.order_id) !== order) return check;
                if (wanted.has(key)) found.add(key);
            }
            check.matched = found.size;
            return check;
        };
    }

    // In the editor only, observe the native call once, return its exact result and
    // restore descriptors on exit. Never inspect a request stream, credentials or headers.
    function observeNetwork(win, doc, codec, emit, started) {
        const undo = [], pending = new Set(), opened = new WeakMap(), seen = new Map();
        let live = true, compare = readback();
        const active = () => live && win.document === doc && T.view(doc) === 'orders';
        const now = () => Date.now();
        function patch(object, name, wrap) {
            return !!safely(() => {
                const descriptor = Object.getOwnPropertyDescriptor(object,name);
                if (typeof descriptor?.value !== 'function') return false;
                const listener = wrap(descriptor.value);
                Object.defineProperty(object,name,{...descriptor,value:listener});
                undo.push(() => {
                    if (object[name] === listener) Object.defineProperty(object,name,descriptor);
                });
                return object[name] === listener;
            });
        }
        const endpoint = (raw, verb) => {
            if (!active()) return;
            const url = typeof raw === 'string' ? raw : raw?.url || raw?.href;
            if (typeof url !== 'string') return;
            const route = codec.route(url,doc.baseURI || doc.URL);
            const method = typeof verb === 'string' ? verb.toUpperCase() : 'GET';
            if (route && T.actions.has(method)) return { ...route,method };
        };
        function begin(transport, route, raw, opaque) {
            if (!route || !active()) return;
            const time = now();
            const restricted = privateRoute(route.path);
            const body = restricted ? {format:'skipped'} : opaque ? {format:'opaque'} : codec.body(raw);
            const ref = emit('request',{transport,...route,body});
            if (!ref) return;
            seen.set(route.path,time);
            return {time,ref,restricted,path:route.path,method:route.method};
        }
        function inspect(call,code,data) {
            if (!active() || code < 200 || code >= 300) return;
            const result = safely(() => compare(call,data));
            if (result) call.readback = result;
        }
        function end(call,code,extra={}) {
            if (!call || !active()) return;
            const packet = {ref:call.ref,status:status(code),durationMs:clamp(now()-call.time,TTL),...extra};
            return emit('response',packet);
        }
        function failed(call) {
            safely(() => end(call,0,{outcome:'network-error'}));
        }

        // Bound memory even on a large result set. Only the clone's reader is used.
        async function responseShape(response,call) {
            const mime = response.headers?.get('content-type') || '';
            if (!/json/i.test(mime)) return {format:'other'};
            if (Number(response.headers.get('content-length')) > T.limit) return {format:'limited'};
            const copy = response.clone();
            if (!copy.body) return {format:'none'};
            const reader = copy.body.getReader(), decoder = new TextDecoder();
            let text = '', size = 0;
            const abort = () => { reader.cancel().catch(() => {}); };
            pending.add(abort);
            try {
                while (active()) {
                    const {value,done} = await reader.read();
                    if (done) return codec.body(text + decoder.decode(),data => inspect(call,response.status,data));
                    size += value.byteLength;
                    if (size > T.limit) { abort(); return {format:'limited'}; }
                    text += decoder.decode(value,{stream:true});
                }
                abort();
            } finally { pending.delete(abort); }
        }
        const fetchHook = patch(win,'fetch',original => function (input,init) {
            const call = safely(() => {
                const route = endpoint(input,init?.method || input?.method);
                return route && begin('fetch',route,init?.body,!init?.body && !!input?.body);
            });
            let promise;
            try { promise = Reflect.apply(original,this,arguments); }
            catch (error) { failed(call); throw error; }
            if (call) safely(() => {
                promise.then(response => {
                    if (!end(call,response.status,{redirected:!!response.redirected}) || call.restricted
                        || response.redirected || !response.status) return;
                    responseShape(response,call).then(body => {
                        if (body && active()) emit('response-body',{ref:call.ref,body,readback:call.readback});
                    }).catch(() => safely(() => {
                        if (active()) emit('response-body',{ref:call.ref,body:{format:'unreadable'}});
                    }));
                },() => failed(call)).catch(() => {});
            });
            return promise;
        });

        const proto = safely(() => win.XMLHttpRequest?.prototype);
        const openHook = patch(proto,'open', original => function (method,url) {
            const result = Reflect.apply(original,this,arguments);
            safely(() => {
                opened.delete(this);
                const route = endpoint(url,method);
                if (route) opened.set(this,route);
            });
            return result;
        });
        const xhrHook = openHook && patch(proto,'send', original => function (body) {
            const call = safely(() => begin('xhr',opened.get(this),body));
            const detach = () => {
                pending.delete(detach);
                this.removeEventListener('load',complete,{capture:true});
                this.removeEventListener('loadend',complete);
            };
            const complete = () => safely(() => {
                detach();
                if (!call || !active()) return;
                const redirected = !!this.responseURL && codec.route(this.responseURL,doc.URL)?.path !== call.path;
                if (call.restricted || redirected || !this.status) {
                    end(call,this.status,{redirected});
                    return;
                }
                const data = safely(() => {
                    const check = data => inspect(call,this.status,data);
                    if (this.responseType === 'json') {
                        check(this.response);
                        return {format:'json',fields:codec.shape(this.response)};
                    }
                    if (!this.responseType || this.responseType === 'text') return codec.body(this.responseText,check);
                    return {format:'other'};
                });
                end(call,this.status,{body:data || {format:'unreadable'},readback:call.readback});
            });
            if (call) safely(() => {
                // Observe a successful load before its handler starts a list refresh.
                // loadend also covers aborts, network errors and timeouts.
                this.addEventListener('load',complete,{once:true,capture:true});
                this.addEventListener('loadend',complete,{once:true});
                pending.add(detach);
            });
            try { return Reflect.apply(original,this,arguments); }
            catch (error) { if (call) { safely(detach); failed(call); } throw error; }
        });
        if (openHook && !xhrHook) safely(undo.pop());

        // Initial resources may finish before the frame load event, or the app
        // may hold an earlier fetch reference. Do not invent a verb or a body.
        function resources(list) {
            if (!active()) return;
            for (const entry of list) {
                if (!['fetch','xmlhttprequest'].includes(entry.initiatorType)) continue;
                const time = win.performance.timeOrigin + entry.startTime;
                if (!Number.isFinite(time) || time < started) continue;
                const route = codec.route(entry.name,doc.URL);
                if (!route || seen.has(route.path)) continue;
                emit('timing',{...route,startMs:clamp(time-started,TTL),durationMs:clamp(entry.duration,TTL),
                    status:status(entry.responseStatus)});
            }
        }
        const timing = !!safely(() => {
            const watcher = new win.PerformanceObserver(list => safely(() => resources(list.getEntries())));
            watcher.observe({entryTypes:['resource']});
            undo.push(() => watcher.disconnect());
            return true;
        });
        emit('coverage',{fetch:fetchHook,xhr:xhrHook,timing});
        safely(() => resources(win.performance.getEntriesByType('resource')));
        return () => {
            live = false;
            compare = null;
            for (const stop of pending) safely(stop);
            pending.clear();
            for (const restore of undo.reverse()) safely(restore);
        };
    }

    function observeView(win,doc,screen,emit,started) {
        const codec = T.create(), editorView = screen === 'orders';
        let last = '', debounce, connected = true;
        const active = () => connected && win.document === doc && T.view(doc) === screen;
        function layout(force) {
            if (!editorView || !active()) return;
            const controls = codec.layout(doc);
            const signature = JSON.stringify(controls);
            if (force || signature !== last) {
                last = signature;
                emit('layout',{controls});
            }
        }
        function changed() {
            if (!connected || debounce) return;
            debounce = setTimeout(() => { debounce = null; safely(() => layout(false)); },280);
        }
        const events = editorView ? ['click','dblclick','focusin','change','submit','invalid'] : ['click'];
        const handle = event => safely(() => {
            if (!active()) return;
            const details = codec.gesture(event,screen);
            if (!details) return;
            emit(event.type,details);
            if (editorView && event.type !== 'focusin') changed();
        });
        for (const name of events) doc.addEventListener(name,handle,true);
        let observer, stopNetwork, style;
        if (editorView) {
            // Keep the separate helper overlay out of the native workflow.
            style = doc.createElement('style');
            style.textContent = '#asklipios-odigies-panel{display:none!important}';
            (doc.head || doc.body).appendChild(style);
            stopNetwork = safely(() => observeNetwork(win,doc,codec,emit,started));
            if (!stopNetwork) emit('coverage',{xhr:false,fetch:false,timing:false});
            safely(() => {
                observer = new MutationObserver(changes => {
                    if (changes.some(c => !c.target.closest?.('[data-order-recorder]'))) changed();
                });
                observer.observe(doc.body,{subtree:true,childList:true,attributes:true,
                    attributeFilter:['disabled','hidden','required','aria-hidden']});
            });
            safely(() => layout(true));
        }
        return {
            screen, mark:() => safely(() => layout(true)),
            close() {
                connected = false;
                safely(() => observer?.disconnect());
                safely(() => clearTimeout(debounce));
                safely(() => stopNetwork?.());
                safely(() => style?.remove());
                for (const name of events) safely(() => doc.removeEventListener(name,handle,true));
            }
        };
    }

    // These are observations, never a claim that the nurse received an order.
    function summarize(events) {
        const requests = events.filter(e => e.kind === 'request');
        const responses = new Map(events.filter(e => e.kind === 'response').map(e => [e.ref,e]));
        const stages = [], attempts = [];
        const checks = new Map(), waiting = new Map();
        const bodies = new Map(events.filter(e => e.kind === 'response-body').map(e => [e.ref,e]));
        const count = v => Number.isSafeInteger(v?.length) && v.length >= 0 ? v.length : null;
        for (const e of requests) {
            const answer = responses.get(e.seq);
            let stage;
            if (e.path === editor && e.method === 'POST') {
                stage = 'new-guide';
                checks.delete(e.view);
                waiting.delete(e.view);
            }
            if (e.path === editor && e.method === 'GET') {
                const pending = waiting.get(e.view);
                stage = 'read-list';
                if (pending && e.seq > pending.response && e.ms - pending.ms <= 120000) {
                    stage = 'read-after-create';
                    pending.attempt.listRequest = e.seq;
                    waiting.delete(e.view);
                }
            }
            if (e.path.startsWith('/pharmacy/') && e.method === 'POST') stage = 'pharmacy-post';
            if (e.path === '/pharmacy/check-interactions' && e.method === 'POST') {
                checks.set(e.view,e);
            }
            if (e.method === 'POST' && e.path === createOrder) {
                stage = 'create-order';
                const check = checks.get(e.view);
                const checkResponse = responses.get(check?.seq);
                const recent = checkResponse && checkResponse.seq < e.seq && e.ms-check.ms <= 120000;
                const attempt = {
                    request:e.seq, view:e.view, status:answer?.status ?? null,
                    interactionRequest:recent ? check.seq : null,
                    interactionStatus:recent ? checkResponse.status : null,
                    medicineLines:count(e.body?.fields?.lines),
                    scheduled:count((bodies.get(e.seq) || answer)?.body?.fields?.instructions),
                    listRequest:null
                };
                attempts.push(attempt);
                checks.delete(e.view);
                waiting.delete(e.view);
                if (answer?.status>=200 && answer.status<300) {
                    waiting.set(e.view,{attempt,response:answer.seq,ms:e.ms});
                }
            }
            if (stage) stages.push({stage, request:e.seq, response:answer?.seq || null, status:answer?.status ?? null});
        }
        return {
            editorViews:events.filter(e => e.kind === 'view' && e.screen === 'orders').length,
            clicks:events.filter(e => e.kind === 'click').length,
            requests:requests.length,
            responses:responses.size,
            unanswered:requests.filter(e => !responses.has(e.seq)).map(e => e.seq),
            timingsOnly:events.filter(e => e.kind === 'timing').length,
            readbacks:events.filter(e => e.readback).map(e => ({listRequest:e.ref,...e.readback})),
            stages,attempts
        };
    }

    let tab, trace, timer, pendingSave, expiry, visible = false, size = 0, lastAction = 0;
    let box, contents, rendering, paused = false, left = false;
    const views = new Map();
    const active = () => trace && !trace.reason;
    const age = () => clamp(Date.now() - trace.started,TTL);
    const expired = () => trace && Date.now() >= (trace.ended || trace.started + TTL) + TTL;

    function save() {
        clearTimeout(pendingSave);
        pendingSave = null;
        if (!tab) return;
        try {
            // Private userscript tab data only. Preserve other tab settings.
            if (trace) tab[KEY] = JSON.stringify(trace);
            else delete tab[KEY];
            GM_saveTab(tab);
        } catch { tab = null; }
    }
    function record(kind,details={}) {
        if (!active() || paused) return;
        if (age() === TTL) { stop('timeout'); return; }
        const seq = trace.events.length + 1;
        const event = {seq,ms:age(),kind,...details};
        if (kind === 'request' && lastAction) event.afterAction = lastAction;
        if (['click','change','submit','dblclick','invalid'].includes(kind)) lastAction = seq;
        const next = size + JSON.stringify(event).length + 1;
        if (seq > MAX || next > SIZE) {
            // Wait until any in-progress hook installation has finished.
            if (!trace.reason) {
                const session = trace;
                setTimeout(() => { if (trace === session && active()) stop('limit'); },0);
            }
            return;
        }
        trace.events.push(event);
        size = next;
        if (!pendingSave && tab) pendingSave = setTimeout(save,300);
        return seq;
    }
    function disconnect() {
        for (const hook of views.values()) safely(() => hook.close());
        views.clear();
    }
    function removeBar() {
        safely(() => box?.remove());
        box = contents = rendering = null;
    }
    function reset() {
        clearTimeout(expiry);
        left = false;
        trace = null;
        visible = false;
        disconnect();
        removeBar();
        save();
        idle();
    }
    function scheduleRemoval() {
        clearTimeout(expiry);
        if (trace?.ended) expiry = setTimeout(reset,Math.max(1,trace.ended+TTL-Date.now()));
    }
    function start() {
        if (trace) return;
        if (A.careMedications?.active()) {
            const notice=contents?.querySelector('#notice');
            if (notice) notice.textContent='Κλείσε πρώτα τη μεταφορά φαρμάκων. Οι δύο λειτουργίες είναι ξεχωριστές.';
            return;
        }
        trace = {version, started:Date.now(), events:[]};
        size = lastAction = 0;
        visible = true;
        save();
        refresh();
    }
    function stop(reason) {
        if (!active()) return;
        trace.reason = reason;
        trace.ended = trace.started + age();
        disconnect();
        save();
        scheduleRemoval();
        if (!paused) refresh();
    }
    function report() {
        if (!trace?.reason || expired()) return '';
        return JSON.stringify({
            format:'asklipios-order-trace-v1',
            build:A.devBuild?.version || version,
            durationMs:trace.ended-trace.started,
            reason:trace.reason,
            summary:summarize(trace.events),
            events:trace.events
        },null,2);
    }

    // Follow the existing same-origin frame when Care navigates. Record only
    // the ward's launch gesture and the exact native editor, never other tabs.
    function frames() {
        const result = [];
        function visit(win,depth) {
            if (depth > 6) return;
            safely(() => {
                const doc = win.document;
                if (win.location.origin !== window.location.origin) return;
                const frame = win.frameElement;
                if (frame && (!frame.getClientRects().length || frame.hidden)) return;
                const screen = doc.body && T.view(doc);
                if (screen) result.push({win,doc,screen});
                for (let i=0; i<win.frames.length; i++) visit(win.frames[i],depth+1);
            });
        }
        visit(root,0);
        return result;
    }
    function connect(found) {
        for (const [doc,hook] of views) {
            if (!found.some(f => f.doc === doc && hook.screen === f.screen)) {
                views.delete(doc);
                safely(() => hook.close());
                record('leave',{view:hook.view});
            }
        }
        for (const {win,doc,screen} of found) {
            if (views.has(doc) || !active()) continue;
            const session = trace;
            const view = record('view',{screen});
            if (!view) break;
            const emit = (kind,info) => session === trace ? record(kind,{view,...info}) : undefined;
            const hook = safely(() => observeView(win,doc,screen,emit,session.started));
            if (hook) {
                if (active() && trace === session) views.set(doc,{...hook,view});
                else hook.close();
            } else record('view-unavailable',{view});
        }
    }
    function idle() {
        if (!timer) return;
        clearInterval(timer);
        timer = null;
        window.removeEventListener('load',onLoad,true);
    }
    function onLoad(e) {
        if (e.target?.matches?.('iframe,frame')) safely(refresh);
    }
    function refresh() {
        if (paused) return;
        if (expired() || safely(() => root.document?.querySelector(T.login))) { reset(); return; }
        if (active() && age() === TTL) { stop('timeout'); return; }
        if (!visible && !active()) { removeBar(); idle(); return; }
        if (!timer) {
            timer = setInterval(() => safely(refresh),400);
            window.addEventListener('load',onLoad,true);
        }
        const found = frames();
        if (active()) connect(found);
        const host = found.find(f => f.screen === 'orders') || found[0];
        if (!host) { removeBar(); return; }
        draw(host.doc);
    }


    const title = 'Καταγραφικό · Οδηγίες Ιατρού';
    function open() {
        visible = true;
        refresh();
    }
    function launch(doc) {
        const button = doc.createElement('button');
        button.id = 'ask-order-launch';
        button.type = 'button';
        button.textContent = title;
        button.style.cssText = 'width:100%;margin-top:8px;background:#fff2cc;border-radius:0;color:#222;cursor:pointer';
        button.addEventListener('click',e => { if (e.isTrusted) open(); });
        return button;
    }
    function mount(panel) {
        const anchor = panel.querySelector('#lab-medications');
        if (anchor && !panel.querySelector('#ask-order-launch')) anchor.after(launch(panel.ownerDocument));
    }
    function download(doc) {
        const json = report();
        if (!json) return;
        const url = URL.createObjectURL(new Blob([json], {type:'application/json;charset=utf-8'}));
        try {
            const link = doc.createElement('a');
            link.href = url;
            link.download = 'Asklipios-orders-DEV.json';
            contents.appendChild(link);
            link.click();
            link.remove();
        } finally { setTimeout(() => URL.revokeObjectURL(url),15000); }
    }
    function draw(doc) {
        const state = active() ? 'recording' : trace ? 'report' : 'intro';
        const paint = (id,value) => {
            const el = contents.querySelector('#'+id);
            if (el && el.textContent !== value) el.textContent = value;
        };
        if (box?.ownerDocument !== doc || !box?.isConnected || state !== rendering) {
            removeBar();
            box = doc.createElement('aside');
            box.id = 'ask-order-recorder';
            box.setAttribute('data-order-recorder','');
            box.setAttribute('aria-label',title);
            box.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;right:10px!important;bottom:10px!important;z-index:2147483647!important';
            const position = () => {
                box.style.setProperty('left',left ? '10px' : 'auto','important');
                box.style.setProperty('right',left ? 'auto' : '10px','important');
            };
            position();
            contents = box.attachShadow({mode:'closed'});
            const style = doc.createElement('style');
            style.textContent = `
                section{box-sizing:border-box;font:13px/1.45 Arial,sans-serif;color:#222;background:white;border:2px solid #333;
                    width:min(385px,94vw);max-height:85vh;overflow:auto;box-shadow:0 2px 8px #0003}
                h2{margin:0;padding:6px 9px;font-size:14px;background:#d9eaf7;border-bottom:1px solid #777}
                h2.rec{background:#f4cccc;color:#701c1c}
                p{margin:6px 9px;white-space:pre-line}
                div{display:flex;flex-wrap:wrap;gap:6px;margin:8px}
                button{font:inherit;cursor:pointer;color:#222;background:#f3f3f3;border:1px solid #666;padding:4px 8px;border-radius:0}
                button.main{background:#d9ead3;font-weight:bold}button.stop{background:#f4cccc;font-weight:bold}
                button:focus-visible,button:hover{outline:2px solid #245683}
                textarea{box-sizing:border-box;display:block;margin:8px;width:calc(100% - 16px);height:30vh;white-space:pre;font:12px monospace}
            `;
            const section = doc.createElement('section');
            contents.appendChild(style);
            contents.appendChild(section);
            function item(tag,text,id) {
                const el = doc.createElement(tag);
                if (id) el.id = id;
                el.textContent = text;
                section.appendChild(el);
                return el;
            }
            item('h2',title,'title').className = active() ? 'rec' : '';
            const actions = doc.createElement('div');
            function action(label,fn,cls='') {
                const button = doc.createElement('button');
                button.type = 'button';
                button.textContent = label;
                button.className = cls;
                button.addEventListener('click',e => {
                    if (!e.isTrusted || !box?.isConnected || !button.isConnected) return;
                    try { fn(); }
                    catch { paint('notice','Η ενέργεια δεν ολοκληρώθηκε. Για αντιγραφή πάτησε «Προβολή JSON».'); }
                });
                actions.appendChild(button);
            }
            const close = () => { visible = false; refresh(); };
            if (state === 'intro') {
                item('p','Στην ίδια καρτέλα άνοιξε τις «Οδηγίες Ιατρού» του Care αφού πατήσεις «Έναρξη».');
                item('p','Καταγραφή έως 15 λεπτά. Κρατάει βήματα, δομή πεδίων και αποκρίσεις HTTP, χωρίς κείμενα, τιμές φαρμάκων ή στοιχεία ασθενών.');
                item('p','Χρησιμοποίησε δοκιμαστικό περιστατικό. Η αποστολή στο Care είναι πραγματική.');
                action('Έναρξη',start,'main');
                action('Κλείσιμο',close);
            } else if (active()) {
                item('p','','counts');
                item('p','','progress');
                action('Σημείο',() => {
                    record('marker');
                    for (const hook of views.values()) if (hook.screen === 'orders') hook.mark();
                    refresh();
                });
                action('Διακοπή και αναφορά',() => stop('user'),'stop');
                action('Μετακίνηση',() => { left = !left; position(); });
            } else {
                const stats = summarize(trace.events);
                item('p',trace.reason === 'limit' ? 'Συμπληρώθηκε το όριο της αναφοράς.' :
                    trace.reason === 'timeout' ? 'Συμπληρώθηκαν 15 λεπτά.' : 'Η καταγραφή σταμάτησε.');
                item('p',`Βήματα ${trace.events.length} · Αιτήματα ${stats.requests} · Αποκρίσεις ${stats.responses}`);
                if (!stats.editorViews) item('p','Δεν εντοπίστηκε η φόρμα «Οδηγίες Ιατρού» στην ίδια καρτέλα.');
                else if (!stats.requests) item('p',`Δεν καταγράφηκαν αναλυτικά αιτήματα. Καταγραφές μόνο χρόνου ${stats.timingsOnly}.`);
                else if (!stats.attempts.length) item('p','Δεν καταγράφηκε αποστολή φαρμάκων (create-order).');
                for (const [i,a] of stats.attempts.entries()) {
                    const match = stats.readbacks.find(e => e.createRequest === a.request);
                    const check = a.interactionStatus ? 'HTTP '+a.interactionStatus : 'χωρίς επιβεβαίωση';
                    const code = a.status ? 'HTTP '+a.status : 'χωρίς επιβεβαίωση';
                    const result = match?.matched != null ? `${match.matched}/${match.expected} χορηγήσεις στο ίδιο δελτίο` :
                        a.listRequest ? 'Η λίστα ζητήθηκε χωρίς επαληθευμένη αντιστοίχιση.' : 'Δεν καταγράφηκε επανέλεγχος.';
                    item('p',`${i+1}. Γραμμές ${a.medicineLines??'—'} · Έλεγχος αλληλεπιδράσεων ${check}\ncreate-order · ${code} · ${result}`);
                }
                item('p','Το HTTP δεν επιβεβαιώνει παραλαβή από νοσηλευτή. Έλεγξε το JSON πριν το μοιραστείς. Η τοπική αναφορά διαγράφεται σε 15 λεπτά από τη διακοπή.');
                action('Λήψη JSON',() => download(doc),'main');
                action('Προβολή JSON',() => {
                    const previous = section.querySelector('textarea');
                    if (previous) { previous.remove(); return; }
                    const area = item('textarea','');
                    area.readOnly = true;
                    area.setAttribute('aria-label','Τεχνική αναφορά JSON');
                    area.value = report();
                    area.focus();
                    area.select();
                });
                action('Διαγραφή',reset);
                action('Κλείσιμο',close);
            }
            item('p','','notice');
            section.appendChild(actions);
            doc.body.appendChild(box);
            rendering = state;
        }
        if (active()) {
            const stats = summarize(trace.events);
            const seconds = Math.floor(age()/1000);
            const found = Array.from(views.values()).some(v => v.screen === 'orders');
            paint('title',`● REC · Οδηγίες Ιατρού · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} / 15:00`);
            paint('counts',`Βήματα ${trace.events.length}/${MAX} · Αιτήματα ${stats.requests} · Αποκρίσεις ${stats.responses} · Σημεία ${trace.events.filter(e=>e.kind==='marker').length}`);
            if (tab && (trace.events.length >= MAX*0.9 || size >= SIZE*0.9)) paint('notice','Πλησιάζει το όριο. Ολοκλήρωσε την αναφορά πριν από νέα καταγραφή.');
            paint('progress',found ? (stats.requests ? 'Η φόρμα είναι ενεργή.' : 'Βρέθηκε η φόρμα. Αναμονή αιτήματος…') :
                'Άνοιξε τις «Οδηγίες Ιατρού» στην ίδια καρτέλα.');
        }
        if (!tab && !trace?.reason) paint('notice','Η ανανέωση ολόκληρης της καρτέλας μπορεί να διακόψει την καταγραφή.');
    }


    function restore(data) {
        if (!data || typeof data !== 'object') return;
        tab = data;
        if (trace) { save(); return; }
        if (!tab[KEY]) return;
        const old = safely(() => JSON.parse(tab[KEY]));
        if (![version,'0.18.0-dev.11'].includes(old?.version) || !Number.isFinite(old.started) || old.started > Date.now()
            || !Array.isArray(old.events) || old.events.length > MAX || tab[KEY].length > SIZE + 512
            || (old.reason && !Number.isFinite(old.ended))) {
            save();
            return;
        }
        trace = old;
        if (expired()) { reset(); return; }
        size = JSON.stringify(trace.events).length;
        lastAction = 0;
        visible = true;
        if (active()) record('resume');
        else scheduleRemoval();
        refresh();
    }
    function resume() {
        paused = false;
        if (T.view(root.document) === 'orders' && root.document.body && !root.document.getElementById('ask-order-launch')) {
            const button = launch(root.document);
            button.style.cssText += ';position:fixed;right:10px;bottom:10px;width:auto;z-index:2147483645';
            root.document.body.appendChild(button);
        }
        if (typeof GM_getTab === 'function' && typeof GM_saveTab === 'function') {
            safely(() => GM_getTab(data => { if (!paused) safely(() => restore(data)); }));
        }
        if (trace) refresh();
    }
    window.addEventListener('pagehide',() => {
        if (active()) record('suspend');
        paused = true;
        if (trace) save();
        idle();
        disconnect();
        removeBar();
        clearTimeout(expiry);
        trace = tab = null;
        visible = false;
    });
    window.addEventListener('pageshow',e => { if (e.persisted) safely(resume); });

    A.orderRecorder = { mount, active:()=>!!active(), readback };
    A.modules.orderRecorder = { version, loaded:true };
    safely(resume);
})();
