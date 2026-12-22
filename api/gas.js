const ALLOWED_METHODS = new Set([
  'getInitialData',
  'loginUserByIdentity',
  'getEmployees',
  'addEmployee',
  'getLoginFormConfig',
  'saveLoginFormConfig',
  'updateEmployee',
  'deleteEmployee',
  'getQuestions',
  'getQuestionsByTopic',
  'getQuestionsForUser',
  'getQuestionsForAdmin',
  'getPassedExams',
  'startExamAttempt',
  'submitExamAttempt',
  'getExamQuestionImage',
  'addQuestion',
  'updateQuestion',
  'uploadQuestionImage',
  'deleteQuestion',
  'getExamConfig',
  'saveExamLimits',
  'saveExamScores',
  'saveExamConfig',
  'saveExamRandomize',
  'saveExamAntiCheat',
  'saveExamQuestionCounts',
  'saveCertConfig',
  'getDatabase',
  'getAnswerLogByUser',
  'getAnswerLogByExamAndUser',
  'getAnswerAnalysis',
  'getReportData',
  'generateCertificateForRow',
  'searchCertificates',
  'getMyCertificates',
  'updateAndRegenerateCert'
]);

const GAS_TIMEOUT_MS = 25000;
const GAS_MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [300, 800, 1500];

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

function getBodyPreview(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function parseJsonResponse(text, response) {
  try {
    return JSON.parse(text);
  } catch (_) {
    const contentType = response.headers.get('content-type') || 'unknown';
    const preview = getBodyPreview(text);
    const error = new Error(
      `Google Apps Script returned non-JSON: HTTP ${response.status}, ${contentType}`
    );
    error.code = 'GAS_NON_JSON';
    error.status = response.status;
    error.contentType = contentType;
    error.preview = preview;
    throw error;
  }
}

async function fetchGasJson(gasUrl, requestBody) {
  let lastError;

  for (let attempt = 0; attempt < GAS_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GAS_TIMEOUT_MS);

    try {
      const response = await fetch(gasUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: requestBody,
        // Apps Script ContentService may redirect the response to a temporary
        // googleusercontent.com URL. Let the runtime follow that redirect.
        redirect: 'follow',
        signal: controller.signal
      });

      const text = await response.text();

      let data;
      try {
        data = parseJsonResponse(text, response);
      } catch (error) {
        lastError = error;

        // A temporary Apps Script redirect endpoint can occasionally return
        // 404 or another transient server response. Retry the complete POST
        // so Google can issue a fresh redirect URL.
        if (isRetryableStatus(response.status) && attempt < GAS_MAX_ATTEMPTS - 1) {
          await sleep(RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
          continue;
        }
        throw error;
      }

      if (!response.ok) {
        const error = new Error(`Google Apps Script returned HTTP ${response.status}`);
        error.code = 'GAS_HTTP_ERROR';
        error.status = response.status;
        error.data = data;
        lastError = error;

        if (isRetryableStatus(response.status) && attempt < GAS_MAX_ATTEMPTS - 1) {
          await sleep(RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
          continue;
        }
        throw error;
      }

      return data;
    } catch (error) {
      if (error && error.name === 'AbortError') {
        lastError = new Error(`Google Apps Script request timed out after ${GAS_TIMEOUT_MS} ms`);
        lastError.code = 'GAS_TIMEOUT';
      } else {
        lastError = error;
      }

      const retryableNetworkError = !error ||
        error.code === 'ECONNRESET' ||
        error.code === 'ETIMEDOUT' ||
        error.code === 'GAS_TIMEOUT';

      if (retryableNetworkError && attempt < GAS_MAX_ATTEMPTS - 1) {
        await sleep(RETRY_DELAYS_MS[attempt] || RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
        continue;
      }

      throw lastError;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw lastError || new Error('Google Apps Script request failed');
}

function getSafeClientError(error) {
  if (!error) return 'Google Apps Script backend request failed';
  if (error.code === 'GAS_TIMEOUT') return error.message;
  if (error.code === 'GAS_NON_JSON') {
    return 'Google Apps Script returned a non-JSON response. Check its Web App deployment and permissions.';
  }
  if (error.code === 'GAS_HTTP_ERROR') {
    return `Google Apps Script returned HTTP ${error.status}`;
  }
  return error.message || 'Google Apps Script backend request failed';
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({
      success: false,
      message: 'Method not allowed'
    });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const token = process.env.GAS_API_TOKEN;

  if (!gasUrl || !token) {
    return res.status(500).json({
      success: false,
      message: 'Vercel environment is missing GAS_WEB_APP_URL or GAS_API_TOKEN'
    });
  }

  let payload = req.body;

  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch (_) {
      return res.status(400).json({
        success: false,
        message: 'Invalid JSON body'
      });
    }
  }

  if (!payload || typeof payload.method !== 'string' || !ALLOWED_METHODS.has(payload.method)) {
    return res.status(400).json({
      success: false,
      message: 'Method not allowed'
    });
  }

  if (payload.args !== undefined && !Array.isArray(payload.args)) {
    return res.status(400).json({
      success: false,
      message: 'args must be an array'
    });
  }

  const requestBody = JSON.stringify({
    token,
    method: payload.method,
    args: payload.args || []
  });

  try {
    const data = await fetchGasJson(gasUrl, requestBody);
    return res.status(200).json(data);
  } catch (error) {
    console.error('GAS proxy failed:', {
      code: error && error.code,
      status: error && error.status,
      contentType: error && error.contentType,
      preview: error && error.preview,
      message: error && error.message
    });

    return res.status(502).json({
      success: false,
      message: getSafeClientError(error)
    });
  }
};
