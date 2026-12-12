/** DOM-based visual verification: assert the pages render their key structures (liluts HIVE skin). */
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const failures = [];
  const check = (name, cond, detail = '') => {
    console.log(`  ${cond ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
    if (!cond) failures.push(name);
  };

  // ---- landing ----
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const landing = await page.evaluate(() => document.body.innerText);
  check('landing: title', /HIVE/.test(landing));
  check('landing: create + join sections', /Create a table/.test(landing) && /Join a table/.test(landing));
  check('landing: house rules toggles', /Free Perch pot/.test(landing) && /Double LAUNCH salary/.test(landing) && /No auctions/.test(landing));
  check('landing: liluts co-brand', /Keplar Flow Limited/.test(landing));
  check('landing: SDG badges', /SDG 1/.test(landing) && /SDG 9/.test(landing));
  check('landing: no classic names', !/Mediterranean|Boardwalk|MONOPOLY VOICE/.test(landing));

  // ---- create room, seed players, start, play ----
  const res = await page.request.post('http://localhost:3000/api/rooms', {
    data: { hostName: 'Ada', houseRules: { freeParkingPot: true, doubleGo: false, noAuctions: false } },
  });
  const { roomId, playerId, token } = await res.json();
  for (const name of ['Ben', 'Cleo', 'Dex']) {
    await page.request.post(`http://localhost:3000/api/rooms/${roomId}/join`, { data: { name } });
  }
  await page.evaluate((args) => {
    const { roomId, playerId, token } = args;
    localStorage.setItem(`mv:${roomId}`, JSON.stringify({ roomId, playerId, token, name: 'Ada' }));
  }, { roomId, playerId, token });

  await page.goto(`http://localhost:3000/room/${roomId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const lobby = await page.evaluate(() => document.body.innerText);
  check('lobby: seat count', /4\/6 seated/.test(lobby));
  check('lobby: start button (host)', /Start the game/.test(lobby));
  check('lobby: invite link', /Copy invite link/.test(lobby));
  await page.screenshot({ path: '/home/z/my-project/download/hive-lobby.png' });

  // start + play a few turns via API while watching SSE update the UI
  const act = (type, extra = {}) => page.evaluate(async (args) => {
    const { roomId, playerId, token, type, extra } = args;
    const state = await (await fetch(`/api/rooms/${roomId}/snapshot`)).json();
    const turn = state.state.turnPlayerId;
    if (turn !== playerId) return { skipped: true };
    await fetch(`/api/rooms/${roomId}/actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, playerId, token, actionId: 'dom-' + Math.random(), ...extra }),
    });
    return { skipped: false };
  }, { roomId, playerId, token, type, extra });

  await page.evaluate(async (args) => {
    await fetch('/api/rooms/' + args.roomId + '/actions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'startGame', playerId: args.playerId, token: args.token, actionId: 'dom-start' }),
    });
  }, { roomId, playerId, token });
  await page.waitForTimeout(1000);
  for (let i = 0; i < 10; i++) {
    const s = await page.evaluate(async (roomId) => {
      const d = await (await fetch(`/api/rooms/${roomId}/snapshot`)).json();
      return d.state;
    }, roomId);
    if (s.turnPlayerId === playerId) {
      if (s.fsm === 'PRE_ROLL' || s.fsm === 'JAIL_CHOICE') await act('roll');
      else if (s.fsm === 'LANDING_BUY') await act('buy');
      else if (s.fsm === 'POST_MOVE_ASSETS') await act('endTurn');
    }
    await page.waitForTimeout(400);
  }

  const board = await page.evaluate(() => document.body.innerText);
  check('board: game running', /turn/i.test(board));
  check('board: player rails render', /Ada/.test(board) && /Ben/.test(board) && /Cleo/.test(board));
  check('board: table log renders', /table log/i.test(board));
  check('board: LAUNCH corner', /COLLECT .?200/.test(board) && /LAUNCH/.test(board));
  check('board: Free Perch with pot rule', /FREE PERCH/.test(board));
  check('board: title deeds on tiles', /WAXWING ROW/.test(board) || /HOLLOW COMB/.test(board));
  check('board: house-rule chip', /POT/.test(board));
  check('board: room code chip', new RegExp(roomId).test(board));
  check('board: hive branding', /by liluts/.test(board));
  await page.screenshot({ path: '/home/z/my-project/download/hive-board.png' });

  // pixel sanity: board screenshot not blank
  const stats = await page.evaluate(() => {
    const el = document.querySelector('main');
    return { w: el.offsetWidth, h: el.offsetHeight };
  });
  check('board: layout has size', stats.w > 900 && stats.h > 700, `${stats.w}x${stats.h}`);

  await browser.close();
  console.log(failures.length ? `\n✗ FAILED: ${failures}` : '\n✓ DOM VISUAL CHECK PASSED');
  process.exit(failures.length ? 1 : 0);
})();
