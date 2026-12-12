/** Visual check: screenshot landing + lobby + board via Playwright. */
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  // 1. landing
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.screenshot({ path: '/tmp/mv-landing.png' });
  console.log('landing captured');

  // 2. create a table via API and open it
  const res = await page.request.post('http://localhost:3000/api/rooms', {
    data: { hostName: 'Ada', houseRules: { freeParkingPot: true, doubleGo: false, noAuctions: false } },
  });
  const { roomId, playerId, token } = await res.json();

  // seed two more players so the lobby looks real
  for (const name of ['Ben', 'Cleo']) {
    await page.request.post(`http://localhost:3000/api/rooms/${roomId}/join`, { data: { name } });
  }

  // host identity into localStorage, then load the room
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(([roomId, playerId, token]) => {
    localStorage.setItem(`mv:${roomId}`, JSON.stringify({ roomId, playerId, token, name: 'Ada' }));
  }, [roomId, playerId, token]);
  await page.goto(`http://localhost:3000/room/${roomId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/mv-lobby.png' });
  console.log('lobby captured');

  // 3. start the game and play one roll
  await page.evaluate(async ([roomId, playerId, token]) => {
    await fetch(`/api/rooms/${roomId}/actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'startGame', playerId, token, actionId: 'vis-start' }),
    });
  }, [roomId, playerId, token]);
  await page.waitForTimeout(1200);
  // roll if it's Ada's turn
  const state = await page.evaluate(async (roomId) => {
    const r = await fetch(`/api/rooms/${roomId}/snapshot`);
    return (await r.json()).state;
  }, roomId);
  if (state.turnPlayerId === playerId && state.fsm === 'PRE_ROLL') {
    await page.evaluate(async ([roomId, playerId, token]) => {
      await fetch(`/api/rooms/${roomId}/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'roll', playerId, token, actionId: 'vis-roll' }),
      });
    }, [roomId, playerId, token]);
    await page.waitForTimeout(1200);
  }
  await page.screenshot({ path: '/tmp/mv-board.png' });
  console.log('board captured');

  await browser.close();
  console.log('DONE');
})();
