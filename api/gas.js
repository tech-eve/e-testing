const ALLOWED_METHODS = new Set([
  'getInitialData', 'loginUserByIdentity', 'getEmployees', 'addEmployee',
  'getLoginFormConfig', 'saveLoginFormConfig',
  'updateEmployee', 'deleteEmployee', 'getQuestions', 'getQuestionsByTopic',
  'getQuestionsForUser', 'getQuestionsForAdmin', 'getPassedExams', 'startExamAttempt', 'submitExamAttempt', 'getExamQuestionImage', 'addQuestion', 'updateQuestion',
  'uploadQuestionImage',
  'deleteQuestion', 'getExamConfig',
  'saveExamLimits', 'saveExamScores', 'saveExamConfig', 'saveExamRandomize', 'saveExamQuestionCounts', 'saveCertConfig',
  'getDatabase', 'getAnswerLogByUser',
  'getAnswerLogByExamAndUser', 'getAnswerAnalysis', 'getReportData',
  'generateCertificateForRow', 'searchCertificates', 'getMyCertificates',
  'updateAndRegenerateCert'
]);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const token = process.env.GAS_API_TOKEN;
  if (!gasUrl || !token) {
    return res.status(500).json({ success: false, message: 'Vercel environment is missing GAS_WEB_APP_URL or GAS_API_TOKEN' });
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); }
    catch (_) { return res.status(400).json({ success: false, message: 'Invalid JSON body' }); }
  }
  if (!payload || typeof payload.method !== 'string' || !ALLOWED_METHODS.has(payload.method)) {
    return res.status(400).json({ success: false, message: 'Method not allowed' });
  }
  if (payload.args !== undefined && !Array.isArray(payload.args)) {
    return res.status(400).json({ success: false, message: 'args must be an array' });
  }

  try {
    const requestBody = JSON.stringify({ token, method: payload.method, args: payload.args || [] });
    let text = '';
    let upstream;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let cookie = '';
      upstream = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        redirect: 'manual'
      });
      // ContentService redirects to a one-time googleusercontent URL.
      for (let redirects = 0; redirects < 5 && upstream.status >= 300 && upstream.status < 400; redirects += 1) {
        const location = upstream.headers.get('location');
        if (!location) break;
        const setCookie = upstream.headers.get('set-cookie');
        if (setCookie) cookie = setCookie.split(',').map(value => value.split(';', 1)[0]).join('; ');
        const headers = { 'Content-Type': 'application/json' };
        if (cookie) headers.Cookie = cookie;
        upstream = await fetch(new URL(location, gasUrl), { method: 'GET', headers, redirect: 'manual' });
      }
      text = await upstream.text();
      if (upstream.status !== 404 || text.trim().startsWith('{')) break;
      await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
    }
    let data;
    try { data = JSON.parse(text); }
    catch (_) { throw new Error('Google Apps Script returned a non-JSON response. Check its Web App deployment and permissions.'); }
    return res.status(200).json(data);
  } catch (error) {
    console.error('GAS proxy failed:', error);
    return res.status(502).json({ success: false, message: error.message || 'Google Apps Script backend request failed' });
  }
};
