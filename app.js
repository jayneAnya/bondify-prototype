// Bondify Prototype JS
(function(){
  const view = document.getElementById('view');
  const templates = Object.fromEntries(
    Array.from(document.querySelectorAll('template')).map(t => [t.id, t])
  );
  const state = {
    user: JSON.parse(localStorage.getItem('bondify:user') || 'null'),
    roomId: null,
    tab: 'video',
  };

  // Simple router
  function route(){
    const hash = location.hash || '#/onboarding';
    const [_, path, param] = hash.split('/');
    if(!state.user && path !== 'onboarding'){
      return render('tpl-onboarding', mountOnboarding);
    }
    switch(path){
      case 'onboarding': render('tpl-onboarding', mountOnboarding); break;
      case 'dashboard': render('tpl-dashboard', mountDashboard); break;
      case 'room': state.roomId = decodeURIComponent(param||''); render('tpl-room', mountRoom); break;
      case 'movies': render('tpl-movies', mountMovies); break;
      case 'games': render('tpl-games', mountGames); break;
      case 'notifications': render('tpl-notifications', mountNotifs); break;
      case 'settings': render('tpl-settings', mountSettings); break;
      default: location.hash = '#/dashboard';
    }
  }

  function render(tid, after){
    view.innerHTML = '';
    const node = templates[tid].content.cloneNode(true);
    view.appendChild(node);
    after && after();
  }

  // Utilities
  const uid = () => Math.random().toString(36).slice(2,8).toUpperCase();
  function now(){ return new Date().toISOString(); }

  // Event bus per room using localStorage (works across tabs)
  function roomKey(rid){ return `bondify:room:${rid}`; }
  function sendRoom(rid, type, payload){
    const msg = {type, payload, ts: now(), sender: state.user?.name || 'Anonymous'};
    localStorage.setItem(roomKey(rid), JSON.stringify(msg));
  }
  window.addEventListener('storage', ev => {
    if(!state.roomId || ev.key !== roomKey(state.roomId)) return;
    const msg = JSON.parse(ev.newValue||'null');
    if(!msg) return;
    onRoomMessage(msg);
  });

  // Presence (per room) — naive localStorage set
  function presenceKey(rid){ return `bondify:presence:${rid}`; }
  function updatePresence(rid, present){
    const p = JSON.parse(localStorage.getItem(presenceKey(rid))||'{}');
    if(present){
      p[state.user.id] = {name: state.user.name, last: Date.now()};
    } else {
      delete p[state.user.id];
    }
    localStorage.setItem(presenceKey(rid), JSON.stringify(p));
    renderPresence(p);
  }
  function renderPresence(p){
    const ul = document.getElementById('presence-list');
    if(!ul) return;
    ul.innerHTML = '';
    Object.values(p).forEach(x => {
      const li = document.createElement('li'); li.textContent = `${x.name}`;
      ul.appendChild(li);
    });
  }

  // Onboarding
  function mountOnboarding(){
    document.getElementById('ob-continue').onclick = () => {
      const name = document.getElementById('ob-name').value || 'Guest';
      const type = document.getElementById('ob-type').value || 'friends';
      state.user = {id: uid(), name, type};
      localStorage.setItem('bondify:user', JSON.stringify(state.user));
      location.hash = '#/dashboard';
    };
  }

  // Dashboard
  function mountDashboard(){
    const events = JSON.parse(localStorage.getItem('bondify:events')||'[]');
    const list = document.getElementById('events-list');
    list.innerHTML = events.map(e => `<li><strong>${e.title}</strong> – ${e.when}</li>`).join('') || '<li>No events yet</li>';

    document.getElementById('btn-new-event').onclick = () => {
      const title = prompt('Event title', 'Movie Night');
      const when = prompt('When (e.g., 2025-09-01 19:00)', '');
      if(!title || !when) return;
      const evts = JSON.parse(localStorage.getItem('bondify:events')||'[]');
      evts.push({title, when});
      localStorage.setItem('bondify:events', JSON.stringify(evts));
      mountDashboard();
    };

    document.getElementById('btn-create-room').onclick = () => {
      const rid = uid();
      location.hash = '#/room/' + encodeURIComponent(rid);
    };
    document.getElementById('btn-join-room').onclick = () => {
      const rid = document.getElementById('join-code').value.trim();
      if(rid) location.hash = '#/room/' + encodeURIComponent(rid);
    };
  }

  // Room
  let videoTimer = null;
  let videoTime = 0;
  let isPlaying = false;

  function mountRoom(){
    const rid = state.roomId;
    document.getElementById('room-id').textContent = rid;
    document.getElementById('invite-code').textContent = rid;
    document.getElementById('btn-leave').onclick = () => { updatePresence(rid, false); location.hash = '#/dashboard'; };

    // presence load
    const p = JSON.parse(localStorage.getItem(presenceKey(rid))||'{}');
    updatePresence(rid, true);
    renderPresence(JSON.parse(localStorage.getItem(presenceKey(rid))||'{}'));

    // tabs
    document.querySelectorAll('.tab').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tabview').forEach(tv => tv.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      };
    });

    // chat
    const log = document.getElementById('chat-log');
    document.getElementById('chat-send').onclick = sendChat;
    document.getElementById('chat-input').addEventListener('keydown', e => { if(e.key==='Enter') sendChat(); });
    function sendChat(){
      const input = document.getElementById('chat-input');
      const text = input.value.trim(); if(!text) return;
      addChat({sender: state.user.name, text, ts: now()});
      sendRoom(rid, 'chat', {text});
      input.value='';
    }
    function addChat(msg){
      const div = document.createElement('div');
      div.className='tile';
      div.innerHTML = `<div class="hstack" style="justify-content:space-between">
        <strong>${msg.sender}</strong><span class="badge">${new Date(msg.ts).toLocaleTimeString()}</span></div>
        <div>${msg.text}</div>`;
      log.appendChild(div);
      log.scrollTop = log.scrollHeight;
    }

    // video controls
    document.getElementById('btn-play').onclick = () => {
      isPlaying = true; tick();
      sendRoom(rid, 'video', {cmd:'play', time: videoTime});
    };
    document.getElementById('btn-pause').onclick = () => {
      isPlaying = false; clearInterval(videoTimer);
      sendRoom(rid, 'video', {cmd:'pause', time: videoTime});
    };
    const seek = document.getElementById('seek');
    seek.oninput = () => {
      videoTime = parseFloat(seek.value);
      renderVideoTime();
      sendRoom(rid, 'video', {cmd:'seek', time: videoTime});
    };

    function tick(){
      clearInterval(videoTimer);
      videoTimer = setInterval(()=>{
        if(!isPlaying) return;
        videoTime += 0.2;
        if(videoTime>600){ videoTime=600; isPlaying=false; clearInterval(videoTimer); }
        seek.value = videoTime.toFixed(1);
        renderVideoTime();
      },200);
    }
    function renderVideoTime(){
      document.getElementById('video-time').textContent = videoTime.toFixed(1);
    }

    // game init
    initTicTacToe(rid);
  }

  function onRoomMessage(msg){
    const rid = state.roomId;
    if(!rid) return;
    if(msg.type==='chat'){
      const log = document.getElementById('chat-log');
      if(!log) return;
      const div = document.createElement('div');
      div.className='tile';
      div.innerHTML = `<div class="hstack" style="justify-content:space-between">
        <strong>${msg.sender}</strong><span class="badge">${new Date(msg.ts).toLocaleTimeString()}</span></div>
        <div>${msg.payload.text}</div>`;
      log.appendChild(div);
      log.scrollTop = log.scrollHeight;
    } else if(msg.type==='video'){
      const {cmd, time} = msg.payload;
      const seek = document.getElementById('seek');
      if(!seek) return;
      if(typeof time === 'number'){ window.videoTime = time; }
      if(cmd==='play'){ window.isPlaying = true; }
      if(cmd==='pause'){ window.isPlaying = false; }
      if(cmd==='seek'){ window.videoTime = time; }
    } else if(msg.type==='ttt'){
      renderTicTacToe(msg.payload.board, msg.payload.turn);
    } else if(msg.type==='playlist'){
      renderPlaylist();
    }
  }

  // Movies
  function mountMovies(){
    const grid = document.getElementById('movie-grid');
    const dummy = ['Rom-Com Night','Action Duo','Family Cartoon','Mystery Date','Indie Vibes','Classic Laughs','Travel Tales','Sci-Fi Link'];
    grid.innerHTML = dummy.map(t => `
      <div class="movie card">
        <div class="art">Poster</div>
        <strong>${t}</strong>
        <button class="btn small" onclick="location.hash='#/dashboard'">Add to Playlist</button>
      </div>
    `).join('');
  }

  // Games page
  function mountGames(){
    const grid = document.getElementById('games-grid');
    const games = [{id:'ttt', name:'Tic-Tac-Toe (built-in)'}, {id:'quiz', name:'Quick Quiz (placeholder)'}];
    grid.innerHTML = games.map(g => `
      <div class="card">
        <strong>${g.name}</strong>
        <div class="hstack"><button class="btn small" onclick="location.hash='#/room/'+encodeURIComponent('${state.roomId||uid()}')">Open in Room</button></div>
      </div>
    `).join('');
  }

  // Notifications
  function mountNotifs(){
    const ul = document.getElementById('notif-list');
    const notifs = JSON.parse(localStorage.getItem('bondify:notifs')||'[]');
    ul.innerHTML = notifs.map(n => `<li>${n.text} <span class="badge">${n.when}</span></li>`).join('') || '<li>No notifications</li>';
  }

  // Settings
  function mountSettings(){
    document.getElementById('set-name').value = state.user.name;
    document.getElementById('set-type').value = state.user.type;
    document.getElementById('set-save').onclick = () => {
      state.user.name = document.getElementById('set-name').value || state.user.name;
      state.user.type = document.getElementById('set-type').value || state.user.type;
      localStorage.setItem('bondify:user', JSON.stringify(state.user));
      alert('Saved');
    };
  }

  // Playlist (room-scoped)
  function playlistKey(rid){ return `bondify:playlist:${rid}`; }
  function renderPlaylist(){
    const rid = state.roomId; if(!rid) return;
    const list = JSON.parse(localStorage.getItem(playlistKey(rid))||'[]');
    const ul = document.getElementById('playlist'); if(!ul) return;
    ul.innerHTML = '';
    list.forEach((item, idx) => {
      const li = document.createElement('li');
      li.innerHTML = `<div class="hstack" style="justify-content:space-between">
        <span>${item.title}</span>
        <div class="hstack">
          <button class="btn small" data-act="up" data-i="${idx}">▲</button>
          <button class="btn small" data-act="down" data-i="${idx}">▼</button>
          <button class="btn small" data-act="del" data-i="${idx}">✕</button>
        </div></div>`;
      ul.appendChild(li);
    });
  }
  function mountPlaylistHandlers(){
    const rid = state.roomId;
    const addBtn = document.getElementById('pl-add');
    const title = document.getElementById('pl-title');
    const ul = document.getElementById('playlist');
    renderPlaylist();
    addBtn.onclick = () => {
      const t = title.value.trim(); if(!t) return;
      const list = JSON.parse(localStorage.getItem(playlistKey(rid))||'[]');
      list.push({title:t, at: now()});
      localStorage.setItem(playlistKey(rid), JSON.stringify(list));
      title.value='';
      sendRoom(rid,'playlist',{});
    };
    ul.onclick = (e)=>{
      const btn = e.target.closest('button'); if(!btn) return;
      const i = +btn.dataset.i;
      let list = JSON.parse(localStorage.getItem(playlistKey(rid))||'[]');
      if(btn.dataset.act==='del') list.splice(i,1);
      if(btn.dataset.act==='up' && i>0) [list[i-1],list[i]]=[list[i],list[i-1]];
      if(btn.dataset.act==='down' && i<list.length-1) [list[i+1],list[i]]=[list[i],list[i+1]];
      localStorage.setItem(playlistKey(rid), JSON.stringify(list));
      renderPlaylist();
      sendRoom(rid,'playlist',{});
    };
  }

  // Tic-Tac-Toe synced
  function tttKey(rid){ return `bondify:ttt:${rid}`; }
  function initTicTacToe(rid){
    const board = Array(9).fill(null);
    const turn = 'X';
    if(!localStorage.getItem(tttKey(rid))){
      localStorage.setItem(tttKey(rid), JSON.stringify({board, turn}));
    }
    renderTicTacToeState(rid);
    document.getElementById('game-reset').onclick = () => {
      localStorage.setItem(tttKey(rid), JSON.stringify({board:Array(9).fill(null), turn:'X'}));
      renderTicTacToeState(rid);
      sendRoom(rid,'ttt', JSON.parse(localStorage.getItem(tttKey(rid))));
    };
    // playlist handlers
    mountPlaylistHandlers();
  }

  function renderTicTacToeState(rid){
    const {board, turn} = JSON.parse(localStorage.getItem(tttKey(rid)));
    renderTicTacToe(board, turn);
    const root = document.getElementById('tictactoe');
    root.onclick = (e)=>{
      const cell = e.target.closest('.tt-cell'); if(!cell) return;
      const idx = +cell.dataset.i;
      let st = JSON.parse(localStorage.getItem(tttKey(rid)));
      if(st.board[idx] || winner(st.board)) return;
      st.board[idx] = st.turn;
      st.turn = st.turn === 'X' ? 'O' : 'X';
      localStorage.setItem(tttKey(rid), JSON.stringify(st));
      renderTicTacToe(st.board, st.turn);
      sendRoom(rid,'ttt', st);
    };
  }

  function winner(b){
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    for (const [a,c,d] of lines){ if(b[a] && b[a]===b[c] && b[a]===b[d]) return b[a]; }
    return null;
  }

  function renderTicTacToe(board, turn){
    const root = document.getElementById('tictactoe'); if(!root) return;
    const w = winner(board);
    root.innerHTML = '';
    for(let i=0;i<9;i++){
      const div = document.createElement('div');
      div.className = 'tt-cell';
      div.dataset.i = i;
      div.textContent = board[i] || '';
      root.appendChild(div);
    }
    const hint = document.querySelector('#tab-game .hint');
    hint.textContent = w ? `Winner: ${w}` : `Turn: ${turn}`;
  }

  // Room tab playlist mounting when activated
  const origRoute = route;
  route = function(){ origRoute(); setTimeout(()=>{
    if(location.hash.startsWith('#/room/')){
      const btns = document.querySelectorAll('.tabs .tab');
      btns.forEach(b => b.addEventListener('click', ()=>{
        if(b.dataset.tab==='playlist') setTimeout(mountPlaylistHandlers, 0);
      }));
      // Mount immediately if already on playlist
      const active = document.querySelector('.tab.active');
      if(active && active.dataset.tab==='playlist') mountPlaylistHandlers();
    }
  },0)};

  // Start
  window.addEventListener('hashchange', route);
  route();
})();