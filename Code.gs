// ============================================================
//  EXAM SYSTEM - Google Apps Script Backend
//  ไฟล์: Code.gs  (Multi-exam version + Answer Log + Analysis)
// ============================================================

var SS_ID          = "";
var SHEET_LOGIN    = "login";
var SHEET_QUESTION = "Question";
var SHEET_DATABASE = "Database";
var SHEET_SAVE     = "Save";          // ★ NEW: บันทึกคำตอบรายข้อ
var SHEET_LOGIN_CUSTOM_RESPONSES = "LoginCustomResponses";

var DEFAULT_SLIDE_ID  = "19wR4DBNfyP86bCc6oYihD6ZA_AAx-7DFRbhD-39hSzQ";
var DEFAULT_FOLDER_ID = "1s6mgX-xUssOceNzjkuVOfYRIdeGOUfJM";

// ============================================================
//  รันฟังก์ชันนี้ครั้งเดียวใน Script Editor เพื่อขอสิทธิ์
// ============================================================
function authorizeDriveAndSlides() {
  try {
    var token = ScriptApp.getOAuthToken();
    if (!token) throw new Error("ไม่สามารถรับ OAuth Token ได้");
    Logger.log("✅ Token OK: " + token.substring(0,20) + "...");
    var driveRes = UrlFetchApp.fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user",
      { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true }
    );
    var driveJson = JSON.parse(driveRes.getContentText());
    if (driveJson.error) throw new Error("Drive API: " + driveJson.error.message);
    Logger.log("✅ Drive API OK — user: " + driveJson.user.emailAddress);
    var slidesRes = UrlFetchApp.fetch(
      "https://slides.googleapis.com/v1/presentations/dummy_test_id_ignore",
      { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true }
    );
    var slidesCode = slidesRes.getResponseCode();
    if (slidesCode === 403) throw new Error("Slides API permission denied");
    Logger.log("✅ Slides API OK (response: " + slidesCode + ")");
    Logger.log("🎉 Authorization สำเร็จทั้งหมด!");
    return "✅ Authorization สำเร็จ!";
  } catch(e) {
    Logger.log("❌ Error: " + e.message);
    return "❌ Error: " + e.message;
  }
}

function testCertGeneration() {
  var cfg = _readConfig();
  Logger.log("certEnabled:  " + cfg["certEnabled"]);
  Logger.log("certSlideId:  " + cfg["certSlideId"]);
  Logger.log("certFolderId: " + cfg["certFolderId"]);
  var slideId  = String(cfg["certSlideId"]  || DEFAULT_SLIDE_ID).trim();
  var folderId = String(cfg["certFolderId"] || DEFAULT_FOLDER_ID).trim();
  if (!slideId)  { Logger.log("❌ ยังไม่ได้ตั้งค่า Slide ID");   return; }
  if (!folderId) { Logger.log("❌ ยังไม่ได้ตั้งค่า Folder ID"); return; }
  var token = ScriptApp.getOAuthToken();
  var folderRes = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + folderId + "?fields=name,mimeType",
    { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true }
  );
  var folderJson = JSON.parse(folderRes.getContentText());
  if (folderJson.error) { Logger.log("❌ Folder error: " + folderJson.error.message); return; }
  Logger.log("✅ Folder OK: " + folderJson.name);
  var slideRes = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + slideId + "?fields=name,mimeType",
    { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true }
  );
  var slideJson = JSON.parse(slideRes.getContentText());
  if (slideJson.error) { Logger.log("❌ Slide error: " + slideJson.error.message); return; }
  Logger.log("✅ Slide OK: " + slideJson.name + " (" + slideJson.mimeType + ")");
  Logger.log("🎉 พร้อมสร้างเกียรติบัตร!");
}

// ============================================================
//  HELPERS
// ============================================================
// ============================================================
//  ★ SPREADSHEET CACHE — เปิด SS ครั้งเดียวต่อ execution
// ============================================================
var _SS_CACHE = null;
function getSpreadsheet() {
  if (_SS_CACHE) return _SS_CACHE;
  _SS_CACHE = SS_ID !== "" ? SpreadsheetApp.openById(SS_ID)
                           : SpreadsheetApp.getActiveSpreadsheet();
  return _SS_CACHE;
}

// ============================================================
//  ★ BATCH LOAD — รวม 5 calls เป็น 1 เดียว ลดเวลาโหลดหน้าแรก
// ============================================================
function getInitialData(username, role) {
  try {
    var cfg = _readConfig();
    var limits = {}, scores = {}, randomize = {}, questionCounts = {}, antiCheat = {};
    try { limits = JSON.parse(String(cfg.examLimits || "{}")); } catch(e) {}
    try { scores = JSON.parse(String(cfg.examScores || "{}")); } catch(e) {}
    try { randomize = JSON.parse(String(cfg.examRandomize || "{}")); } catch(e) {}
    try { questionCounts = JSON.parse(String(cfg.examQuestionCounts || "{}")); } catch(e) {}
    try { antiCheat = JSON.parse(String(cfg.examAntiCheat || "{}")); } catch(e) {}
    var staff = _getStaffRecord(username);
    var actualRole = staff && String(staff.role || "employee").toLowerCase() === "admin" ? "admin" : "employee";
    var examConfig = {
      passPercent: parseFloat(cfg.passPercent) || 70,
      examOpen: cfg.examOpen === true || String(cfg.examOpen).toLowerCase() === "true",
      certEnabled: cfg.certEnabled === true || String(cfg.certEnabled).toLowerCase() === "true",
      certSlideId: String(cfg.certSlideId || DEFAULT_SLIDE_ID).trim(),
      certFolderId: String(cfg.certFolderId || DEFAULT_FOLDER_ID).trim(),
      examLimits: limits, examScores: scores, examRandomize: randomize, examQuestionCounts: questionCounts, examAntiCheat: antiCheat,
      maxViolations: parseInt(cfg.maxViolations) || 3,
      loginFormFields: _getLoginFormFields()
    };
    var qRes = actualRole === "admin" ? getQuestionsForAdmin(username) : getQuestionsForUser(username);
    var questions = qRes.success ? qRes.data : [];
    var grouped = qRes.success ? qRes.grouped : {};
    var topics = qRes.success ? qRes.topics : [];
    var employees = [], database = [], passed = [], attempts = {};
    if (actualRole === "admin") {
      var empRes = getEmployees(); employees = empRes.success ? empRes.data : [];
      var dbRes = getDatabase(); database = dbRes.success ? dbRes.data : [];
    } else {
      var pRes = getPassedExams(username);
      passed = pRes.passed || []; attempts = pRes.attempts || {};
      if (pRes.limits) limits = pRes.limits;
    }
    return {success:true, examConfig:examConfig, questions:questions, grouped:grouped, topics:topics,
      employees:employees, database:database, passed:passed, attempts:attempts, limits:limits};
  } catch(e) { return {success:false, message:e.message}; }
}

function doGet(e) {
  return HtmlService.createHtmlOutputFromFile("Index")
    .setTitle("ระบบแบบทดสอบออนไลน์")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// JSON RPC endpoint used by the Vercel server-side proxy.
function doPost(e) {
  try {
    var payload = JSON.parse(e && e.postData && e.postData.contents || "{}");
    var expected = PropertiesService.getScriptProperties().getProperty("GAS_API_TOKEN");
    if (!expected || payload.token !== expected) return _jsonResponse({ success: false, message: "Unauthorized" });
    var handlers = {
      getInitialData:getInitialData, loginUserByIdentity:loginUserByIdentity,
      getLoginFormConfig:getLoginFormConfig, saveLoginFormConfig:saveLoginFormConfig,
      getEmployees:getEmployees, addEmployee:addEmployee, updateEmployee:updateEmployee, deleteEmployee:deleteEmployee,
      getQuestions:getQuestions, getQuestionsByTopic:getQuestionsByTopic, getQuestionsForUser:getQuestionsForUser,
      getQuestionsForAdmin:getQuestionsForAdmin, getPassedExams:getPassedExams, startExamAttempt:startExamAttempt,
      submitExamAttempt:submitExamAttempt, getExamQuestionImage:getExamQuestionImage,
      addQuestion:addQuestion, updateQuestion:updateQuestion, deleteQuestion:deleteQuestion,
      uploadQuestionImage:uploadQuestionImage,
      getExamConfig:getExamConfig, saveExamAntiCheat:saveExamAntiCheat, saveExamRandomize:saveExamRandomize, saveExamQuestionCounts:saveExamQuestionCounts,
      saveExamLimits:saveExamLimits, saveExamScores:saveExamScores, saveExamConfig:saveExamConfig, saveCertConfig:saveCertConfig,
      getDatabase:getDatabase,
      getAnswerLogByUser:getAnswerLogByUser, getAnswerLogByExamAndUser:getAnswerLogByExamAndUser,
      getAnswerAnalysis:getAnswerAnalysis, getReportData:getReportData,
      generateCertificateForRow:generateCertificateForRow, searchCertificates:searchCertificates,
      getMyCertificates:getMyCertificates, updateAndRegenerateCert:updateAndRegenerateCert
    };
    if (!Object.prototype.hasOwnProperty.call(handlers, payload.method)) return _jsonResponse({ success: false, message: "Method not allowed" });
    var fn = handlers[payload.method];
    if (typeof fn !== "function") return _jsonResponse({ success: false, message: "Method not allowed" });
    var result = fn.apply(null, Array.isArray(payload.args) ? payload.args : []);
    return _jsonResponse(result === undefined ? null : result);
  } catch(err) {
    return _jsonResponse({ success: false, message: err.message || String(err) });
  }
}

function _jsonResponse(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================
//  AUTH
// ============================================================
function _normalizeLoginValue(value) {
  return String(value == null ? "" : value).trim().replace(/\s+/g, " ").toLowerCase();
}

function _guestStaffKey(fullName, branchcode) {
  var source = _normalizeLoginValue(fullName) + "|" + _normalizeLoginValue(branchcode);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, source, Utilities.Charset.UTF_8);
  var hex = digest.map(function(b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("");
  return "guest_" + hex.substring(0, 24);
}

function loginUserByIdentity(nameOrFirst, lastNameOrBranchcode, branchcode) {
  var loginLock = LockService.getScriptLock();
  var lockAcquired = false;
  try {
    var extraFields = {};
    if (branchcode && typeof branchcode === "object" && !Array.isArray(branchcode)) {
      extraFields = branchcode;
      branchcode = undefined;
    }
    var requiredFields = _getLoginFormFields();
    var fullName, requestedName, code;
    if (branchcode === undefined) {
      fullName = String(nameOrFirst || "").trim().replace(/\s+/g, " ");
      code = String(lastNameOrBranchcode || "").trim();
    } else {
      fullName = (String(nameOrFirst || "") + " " + String(lastNameOrBranchcode || "")).trim().replace(/\s+/g, " ");
      code = String(branchcode || "").trim();
    }
    requestedName = _normalizeLoginValue(fullName);
    if (!requestedName || !code) return { success:false, message:"กรุณากรอกชื่อ-นามสกุล และรหัสสาขาให้ครบ" };
    if (requiredFields.branch && !_normalizeLoginValue(extraFields.branch)) return { success:false, message:"กรุณากรอกชื่อสาขา" };
    if (requiredFields.brand && !_normalizeLoginValue(extraFields.brand)) return { success:false, message:"กรุณาเลือกแบรนด์" };
    var customValuesResult = _normalizeLoginCustomValues(requiredFields.custom, extraFields.custom);
    if (!customValuesResult.success) return { success:false, message:customValuesResult.message };
    loginLock.waitLock(10000);
    lockAcquired = true;
    var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    if (!sheet) sheet = getSpreadsheet().insertSheet(SHEET_LOGIN);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1,1,1,8).setValues([["staffKey","legacyUnused","name","branch","branchcode","role","brand","allowedTopics"]]);
    }
    var data = sheet.getDataRange().getValues();
    var matchedRow = null, inferredBranch = "", matchCount = 0;
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0] || "").trim()) continue;
      if (_normalizeLoginValue(r[4]) === _normalizeLoginValue(code) && !inferredBranch) inferredBranch = String(r[3] || code).trim();
      if (_normalizeLoginValue(r[2]) !== requestedName || _normalizeLoginValue(r[4]) !== _normalizeLoginValue(code)) continue;
      if (requiredFields.branch && _normalizeLoginValue(r[3]) !== _normalizeLoginValue(extraFields.branch)) continue;
      if (requiredFields.brand && _normalizeLoginValue(r[6]) !== _normalizeLoginValue(extraFields.brand)) continue;
      matchCount++;
      if (!matchedRow) matchedRow = r;
    }
    if ((requiredFields.branch || requiredFields.brand) && matchCount > 1) return { success:false, message:"พบข้อมูลพนักงานซ้ำกัน กรุณาติดต่อผู้ดูแลระบบ" };
    if ((requiredFields.branch || requiredFields.brand) && !matchedRow) return { success:false, message:"ข้อมูลไม่ตรงกับรายชื่อพนักงาน กรุณาตรวจสอบข้อมูลหรือติดต่อผู้ดูแลระบบ" };
    if (matchedRow) inferredBranch = String(matchedRow[3] || code).trim();
    if (!inferredBranch) inferredBranch = code;
    if (!matchedRow) {
      matchedRow = [_guestStaffKey(fullName, code), "", fullName, inferredBranch, code, "employee", "", "[]"];
      sheet.appendRow(matchedRow);
    }
    _saveLoginCustomResponses(String(matchedRow[0]).trim(), customValuesResult.values);
    return {
      success:true,
      username:String(matchedRow[0]).trim(),
      name:fullName,
      branch:inferredBranch,
      branchcode:code,
      role:String(matchedRow[5] || "employee").trim() || "employee",
      brand:String(matchedRow[6] || "").trim()
    };
  } catch(e) { return { success: false, message: e.message }; }
  finally { if (lockAcquired) loginLock.releaseLock(); }
}

// ============================================================
//  EMPLOYEES
// ============================================================
function getEmployees() {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    if (!sheet) return { success: false, data: [] };
    var data = sheet.getDataRange().getValues();
    var out  = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0]).trim()) continue;
      out.push({ rowIndex: i+1, username: String(r[0]).trim(),
        name: String(r[2]).trim(), branch: String(r[3]).trim(),
        branchcode: String(r[4]).trim(), role: String(r[5]).trim() || "employee",
        brand: String(r[6] || "").trim(),  // ★ col 7
        allowedTopics: (function(){ try{ return JSON.parse(String(r[7]||'[]')); }catch(e){ return []; } })()  // ★ col 8
      });
    }
    return { success: true, data: out };
  } catch(e) { return { success: false, data: [], message: e.message }; }
}

function addEmployee(emp) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    if (!sheet) return { success: false, message: "ไม่พบชีท login" };
    var allowedJson = JSON.stringify(emp.allowedTopics || []);
    var staffKey = "emp_" + Utilities.getUuid().replace(/-/g, "").substring(0, 16);
    sheet.appendRow([staffKey, "", emp.name, emp.branch, emp.branchcode,
                     emp.role||"employee", emp.brand||"", allowedJson]);
    return { success:true, username:staffKey };
  } catch(e) { return { success: false, message: e.message }; }
}

function updateEmployee(emp) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    if (!sheet) return { success: false, message: "ไม่พบชีท login" };
    var data = sheet.getDataRange().getValues();
    var allowedJson = JSON.stringify(emp.allowedTopics || []);
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(emp.originalUsername).trim()) {
        sheet.getRange(i+1,1,1,8).setValues([[
          emp.originalUsername, "", emp.name, emp.branch, emp.branchcode,
          emp.role||"employee", emp.brand||"", allowedJson   // col8 = allowedTopics
        ]]);
        return { success: true };
      }
    }
    return { success: false, message: "ไม่พบพนักงาน" };
  } catch(e) { return { success: false, message: e.message }; }
}

function deleteEmployee(username) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    if (!sheet) return { success: false, message: "ไม่พบชีท login" };
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(username).trim()) { sheet.deleteRow(i+1); return { success: true }; }
    }
    return { success: false, message: "ไม่พบพนักงาน" };
  } catch(e) { return { success: false, message: e.message }; }
}

// ============================================================
//  QUESTIONS
// ============================================================
function _getStaffRecord(username) {
  var key = String(username || "").trim();
  if (!key) return null;
  var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || "").trim() === key) {
      var allowed = [];
      try { allowed = JSON.parse(String(rows[i][7] || "[]")); } catch(e) {}
      return {username:key, name:String(rows[i][2] || "").trim(), branch:String(rows[i][3] || "").trim(),
        branchcode:String(rows[i][4] || "").trim(), role:String(rows[i][5] || "employee").trim(),
        brand:String(rows[i][6] || "").trim(), allowedTopics:allowed};
    }
  }
  return null;
}
function _isAdmin(username) {
  var staff = _getStaffRecord(username);
  return !!staff && String(staff.role).toLowerCase() === "admin";
}

function _readQuestionData(includeAnswers) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
    if (!sheet) return {success:false, data:[], grouped:{}, topics:[]};
    var data = sheet.getDataRange().getValues(), out = [], grouped = {};
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0]).trim() && !String(r[1]).trim() && !String(r[2]).trim()) continue;
      var title = String(r[0]).trim() || "ไม่มีหัวข้อ";
      var q = {title:title, id:r[1] || i, question:String(r[2]).trim(), opt1:String(r[3]).trim(),
        opt2:String(r[4]).trim(), opt3:String(r[5]).trim(), opt4:String(r[6]).trim(),
        video_detail:String(r[8] || "").trim()};
      if (includeAnswers) q.answer = parseInt(r[7], 10) || 1;
      out.push(q);
      if (!grouped[title]) grouped[title] = [];
      grouped[title].push(q);
    }
    var topics = [], seen = {};
    out.forEach(function(q){if(!seen[q.title]){seen[q.title]=true;topics.push(q.title);}});
    return {success:true,data:out,grouped:grouped,topics:topics};
  } catch(e) { return {success:false,data:[],grouped:{},topics:[],message:e.message}; }
}
function getQuestions() { return _readQuestionData(false); }
function getQuestionsForAdmin(username) {
  if (!_isAdmin(username)) return {success:false,data:[],grouped:{},topics:[],message:"ไม่มีสิทธิ์ดูเฉลย"};
  return _readQuestionData(true);
}
function getQuestionsByTopic(title) {
  try {
    var res = _readQuestionData(false);
    if (!res.success) return res;
    var qs = res.grouped[title] || [];
    return {success:true,data:qs,count:qs.length};
  } catch(e) { return {success:false,data:[],message:e.message}; }
}



// ============================================================
//  BRAND FILTER — กรองหัวข้อให้เหมาะกับ brand ของ user
//  brand = "" หรือ "all" = เห็นทุกหัวข้อ (Admin / ไม่กำหนด)
// ============================================================
var BRANDS = ["Samsung","Vivo","Honor","AIS","Oppo","Realme","Xiaomi","Infinix","Techno"];

function _filterTopicsByBrand(topics, brand) {
  if (!brand || brand === "" || brand.toLowerCase() === "all") return topics;
  var b = brand.trim().toLowerCase();
  return topics.filter(function(title) {
    return title.trim().toLowerCase().indexOf(b) === 0;   // ขึ้นต้นด้วยชื่อ brand
  });
}

function getQuestionsForUser(username) {
  try {
    var loginSheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
    var brand = "";
    var allowedTopics = [];   // col 8 — ถ้ามีจะ override brand filter
    if (loginSheet) {
      var rows = loginSheet.getDataRange().getValues();
      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === String(username).trim()) {
          brand = String(rows[i][6] || "").trim();
          try { allowedTopics = JSON.parse(String(rows[i][7] || "[]")); } catch(e2) { allowedTopics = []; }
          break;
        }
      }
    }
    var res = _readQuestionData(false);
    if (!res.success) return res;

    var filteredTopics;
    if (allowedTopics && allowedTopics.length > 0) {
      // ★ mode: เลือกหัวข้อเฉพาะ — ใช้ allowedTopics (exact match)
      filteredTopics = res.topics.filter(function(t){ return allowedTopics.indexOf(t) > -1; });
    } else {
      // fallback: กรองตาม brand prefix
      filteredTopics = _filterTopicsByBrand(res.topics, brand);
    }

    var filteredGrouped = {};
    filteredTopics.forEach(function(t){ filteredGrouped[t] = res.grouped[t] || []; });
    var filteredData = [];
    filteredTopics.forEach(function(t){ filteredGrouped[t].forEach(function(q){ filteredData.push(q); }); });
    return { success: true, data: filteredData, grouped: filteredGrouped, topics: filteredTopics, brand: brand };
  } catch(e) { return { success: false, data: [], grouped: {}, topics: [], message: e.message }; }
}

function getPassedExams(username) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success: true, passed: [], attempts: {} };
    var data  = sheet.getDataRange().getValues();
    var passed   = [];
    var attempts = {}; // { examTitle: count }
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[2]).trim() !== String(username).trim()) continue;
      var examTitle = String(r[10] || "").trim();
      if (!examTitle) continue;
      // นับทุกครั้งที่สอบ (ผ่านหรือไม่ผ่าน)
      attempts[examTitle] = (attempts[examTitle] || 0) + 1;
      // เก็บว่าหัวข้อไหนผ่านแล้ว
      if (String(r[7]).trim() === "ผ่าน" && passed.indexOf(examTitle) === -1) {
        passed.push(examTitle);
      }
    }
    // ดึง examLimits จาก Config ด้วย
    var cfg    = _readConfig();
    var limRaw = String(cfg["examLimits"] || "{}");
    var limits = {};
    try { limits = JSON.parse(limRaw); } catch(e2) { limits = {}; }
    return { success: true, passed: passed, attempts: attempts, limits: limits };
  } catch(e) { return { success: true, passed: [], attempts: {}, limits: {} }; }
}

function uploadQuestionImage(payload) {
  try {
    if (!payload || !_isAdmin(payload.username)) return {success:false,message:"ไม่มีสิทธิ์อัปโหลดภาพ"};
    var match = String(payload.dataUrl || "").match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/i);
    if (!match) return {success:false,message:"ข้อมูลภาพไม่ถูกต้อง"};
    var bytes = Utilities.base64Decode(match[1]);
    if (!bytes || bytes.length > 1500000) return {success:false,message:"ไฟล์ภาพหลังบีบอัดต้องไม่เกิน 1.5 MB"};
    var props = PropertiesService.getScriptProperties();
    var folderId = props.getProperty("TECHSWAP_QUESTION_IMAGE_FOLDER_ID");
    var folder = null;
    if (folderId) { try { folder = DriveApp.getFolderById(folderId); } catch(ignore) { folder = null; } }
    if (!folder) {
      var lock = LockService.getScriptLock();
      lock.waitLock(5000);
      try {
        folderId = props.getProperty("TECHSWAP_QUESTION_IMAGE_FOLDER_ID");
        if (folderId) { try { folder = DriveApp.getFolderById(folderId); } catch(ignore2) { folder = null; } }
        if (!folder) {
          folder = DriveApp.createFolder("TechSwap Question Images");
          props.setProperty("TECHSWAP_QUESTION_IMAGE_FOLDER_ID", folder.getId());
        }
      } finally { lock.releaseLock(); }
    }
    var baseName = String(payload.fileName || "question-image").replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9ก-๙_-]+/g, "_").substring(0, 48) || "question-image";
    var file = folder.createFile(Utilities.newBlob(bytes, "image/jpeg", "TechSwap_" + baseName + "_" + Utilities.getUuid().substring(0, 8) + ".jpg"));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
    catch(shareError) { try { file.setTrashed(true); } catch(ignore3) {} throw new Error("ตั้งสิทธิ์ให้ผู้เข้าสอบดูภาพไม่ได้: " + shareError.message); }
    return {success:true,fileId:file.getId(),url:"https://drive.google.com/uc?export=view&id=" + encodeURIComponent(file.getId())};
  } catch(e) { return {success:false,message:e.message || String(e)}; }
}

function addQuestion(q) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
    if (!sheet) return { success: false, message: "ไม่พบชีท Question" };
    var nextId = sheet.getLastRow();
    sheet.appendRow([
      q.title || "ไม่มีหัวข้อ",
      nextId,
      q.question, q.opt1, q.opt2, q.opt3, q.opt4, q.answer, q.video_detail||""
    ]);
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function updateQuestion(q) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
    if (!sheet) return { success: false, message: "ไม่พบชีท Question" };
    if (!q || q.id === undefined || q.id === null || !String(q.id).trim()) return { success:false,message:"ไม่พบรหัสข้อสอบ" };
    var answer = Number(q.answer);
    if (answer % 1 !== 0 || answer < 1 || answer > 4) return {success:false,message:"เฉลยต้องเป็นตัวเลือก 1–4"};
    var data = sheet.getDataRange().getValues();
    var targetId = String(q.id).trim();
    for (var i = 1; i < data.length; i++) {
      var rowId = String(data[i][1] || i).trim();
      if (rowId === targetId) {
        sheet.getRange(i+1,1,1,9).setValues([[
          q.title || String(data[i][0]).trim(),
          data[i][1] || q.id, q.question, q.opt1, q.opt2, q.opt3, q.opt4, answer, q.video_detail||""
        ]]);
        return { success: true };
      }
    }
    return { success: false, message: "ไม่พบข้อสอบ" };
  } catch(e) { return { success: false, message: e.message }; }
}

function deleteQuestion(qId) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
    if (!sheet) return { success: false, message: "ไม่พบชีท Question" };
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][1]).trim() === String(qId).trim()) { sheet.deleteRow(i+1); return { success: true }; }
    }
    return { success: false, message: "ไม่พบข้อสอบ" };
  } catch(e) { return { success: false, message: e.message }; }
}

// ============================================================
//  CONFIG
// ============================================================
function _getConfigSheet() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName("Config");
  if (!sheet) {
    sheet = ss.insertSheet("Config");
    sheet.getRange("A1:B5").setValues([
      ["passPercent",  70],
      ["examOpen",     true],
      ["certEnabled",  false],
      ["certSlideId",  DEFAULT_SLIDE_ID],
      ["certFolderId", DEFAULT_FOLDER_ID]
    ]);
  }
  return sheet;
}

function _readConfig() {
  var data = _getConfigSheet().getDataRange().getValues();
  var cfg  = {};
  data.forEach(function(r){ cfg[String(r[0])] = r[1]; });
  return cfg;
}

function _getLoginFormFields() {
  var raw = _readConfig().loginFormFields;
  var parsed = {};
  try { parsed = JSON.parse(String(raw || "{}")); } catch(e) { parsed = {}; }
  var custom = [], seenIds = {}, seenLabels = {};
  if (Array.isArray(parsed.custom)) {
    parsed.custom.slice(0,20).forEach(function(field) {
      if (!field || typeof field !== "object") return;
      var id = String(field.id || "").trim(), label = String(field.label || "").trim();
      var labelKey = label.toLowerCase();
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(id) || !label || label.length > 80 || seenIds[id] || seenLabels[labelKey]) return;
      seenIds[id] = true; seenLabels[labelKey] = true;
      custom.push({id:id, label:label});
    });
  }
  return { branch: parsed.branch === true, brand: parsed.brand === true, custom: custom };
}

function _normalizeLoginCustomValues(fields, input) {
  var values = {};
  if (!Array.isArray(fields) || !fields.length) return {success:true, values:values};
  if (!input || typeof input !== "object" || Array.isArray(input)) return {success:false, message:"กรุณากรอกข้อมูลเพิ่มเติมให้ครบ"};
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var value = typeof input[field.id] === "string" ? input[field.id].trim() : "";
    if (!value) return {success:false, message:"กรุณากรอก" + field.label};
    if (value.length > 200 || /[\u0000-\u001F\u007F]/.test(value)) return {success:false, message:"ข้อมูลในช่อง " + field.label + " ยาวเกินไปหรือมีอักขระที่ไม่รองรับ"};
    values[field.id] = {label:field.label, value:value};
  }
  if (JSON.stringify(values).length > 8192) return {success:false, message:"ข้อมูลเพิ่มเติมมีขนาดใหญ่เกินไป"};
  return {success:true, values:values};
}

function _saveLoginCustomResponses(username, values) {
  if (!values || !Object.keys(values).length) return;
  var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN_CUSTOM_RESPONSES);
  if (!sheet) sheet = getSpreadsheet().insertSheet(SHEET_LOGIN_CUSTOM_RESPONSES);
  if (sheet.getLastRow() === 0) sheet.getRange(1,1,1,3).setValues([["submittedAt","username","fieldValuesJson"]]);
  sheet.appendRow([new Date(), String(username || ""), JSON.stringify(values)]);
}

function getLoginFormConfig() {
  try { return { success:true, fields:_getLoginFormFields() }; }
  catch(e) { return { success:false, message:e.message, fields:{branch:false,brand:false,custom:[]} }; }
}

function saveLoginFormConfig(adminUsername, fields) {
  if (!_isAdmin(adminUsername)) return {success:false,message:"ไม่มีสิทธิ์แก้ไขการตั้งค่า"};
  if (!fields || typeof fields !== "object" || Array.isArray(fields) ||
      typeof fields.branch !== "boolean" || typeof fields.brand !== "boolean") {
    return {success:false,message:"รูปแบบการตั้งค่าช่องเข้าสู่ระบบไม่ถูกต้อง"};
  }
  var customInput = fields.custom === undefined ? _getLoginFormFields().custom : fields.custom;
  if (!Array.isArray(customInput) || customInput.length > 20) return {success:false,message:"เพิ่มฟิลด์ได้ไม่เกิน 20 ช่อง"};
  var custom = [], seenIds = {}, seenLabels = {};
  for (var i = 0; i < customInput.length; i++) {
    var field = customInput[i];
    if (!field || typeof field !== "object" || Array.isArray(field)) return {success:false,message:"รูปแบบฟิลด์เพิ่มเติมไม่ถูกต้อง"};
    var id = String(field.id || "").trim(), label = String(field.label || "").trim(), labelKey = label.toLowerCase();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(id) || !label || label.length > 80 || seenIds[id] || seenLabels[labelKey]) {
      return {success:false,message:"ชื่อฟิลด์ต้องไม่ว่างหรือซ้ำ และต้องไม่เกิน 80 ตัวอักษร"};
    }
    seenIds[id] = true; seenLabels[labelKey] = true;
    custom.push({id:id, label:label});
  }
  try {
    var saved = {branch:fields.branch,brand:fields.brand,custom:custom};
    _upsertConfig("loginFormFields", JSON.stringify(saved));
    return {success:true,fields:saved};
  } catch(e) { return {success:false,message:e.message}; }
}

function _upsertConfig(key, val) {
  var sheet = _getConfigSheet();
  var data  = sheet.getDataRange().getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === key) { sheet.getRange(i+1,2).setValue(val); return; }
  }
  sheet.appendRow([key, val]);
}

function getExamConfig() {
  try {
    var cfg = _readConfig();
    var limRaw = String(cfg["examLimits"] || "{}");
    var limits = {};
    try { limits = JSON.parse(limRaw); } catch(e2) { limits = {}; }
    var scRaw = String(cfg["examScores"] || "{}");
    var scores = {};
    try { scores = JSON.parse(scRaw); } catch(e3) { scores = {}; }
    var questionCounts = {};
    try { questionCounts = JSON.parse(String(cfg["examQuestionCounts"] || "{}")); } catch(e4) { questionCounts = {}; }
    var antiCheat = {};
    try { antiCheat = JSON.parse(String(cfg["examAntiCheat"] || "{}")); } catch(e5) { antiCheat = {}; }
    return {
      success:      true,
      passPercent:  parseFloat(cfg["passPercent"]) || 70,
      examOpen:     cfg["examOpen"] === true  || String(cfg["examOpen"]).toLowerCase()  === "true",
      certEnabled:  cfg["certEnabled"] === true || String(cfg["certEnabled"]).toLowerCase() === "true",
      certSlideId:  String(cfg["certSlideId"]  || DEFAULT_SLIDE_ID).trim(),
      certFolderId: String(cfg["certFolderId"] || DEFAULT_FOLDER_ID).trim(),
      examLimits:    limits,
      examScores:    scores,
      examRandomize: (function(){try{return JSON.parse(String(cfg["examRandomize"]||"{}"));}catch(e){return {};}})(),
      examQuestionCounts: questionCounts,
      examAntiCheat: antiCheat,
      maxViolations: parseInt(cfg["maxViolations"]) || 3,
      loginFormFields: _getLoginFormFields()
    };
  } catch(e) {
    return { success: true, passPercent: 70, examOpen: true, certEnabled: false, certSlideId: "", certFolderId: "", examLimits: {}, examScores: {}, examQuestionCounts: {}, maxViolations: 3 };
  }
}

// บันทึกจำนวนครั้งสอบแต่ละหัวข้อ limits = { "หัวข้อ": จำนวนครั้ง, ... }  0 = ไม่จำกัด
function saveExamLimits(limits) {
  try {
    _upsertConfig("examLimits", JSON.stringify(limits || {}));
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

// คะแนนต่อข้อแต่ละหัวข้อ scores = { "หัวข้อA": 1, "หัวข้อB": 2, ... }  0 = ใช้ % ปกติ
function saveExamScores(scores) {
  try {
    _upsertConfig("examScores", JSON.stringify(scores || {}));
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function saveExamRandomize(adminUsername, randomize) {
  if (!_isAdmin(adminUsername)) return {success:false,message:"ไม่มีสิทธิ์แก้ไขการตั้งค่า"};
  try {
    var clean = {};
    Object.keys(randomize || {}).forEach(function(k){ if (randomize[k] === true) clean[k] = true; });
    _upsertConfig("examRandomize", JSON.stringify(clean));
    return {success:true};
  } catch(e) { return {success:false,message:e.message}; }
}

function saveExamAntiCheat(adminUsername, settings) {
  if (!_isAdmin(adminUsername)) return {success:false,message:"ไม่มีสิทธิ์แก้ไขการตั้งค่า"};
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return {success:false,message:"รูปแบบการตั้งค่าป้องกันการทุจริตไม่ถูกต้อง"};
  try {
    var clean = {};
    Object.keys(settings).forEach(function(topic) {
      if (topic && (settings[topic] === true || settings[topic] === false)) clean[topic] = settings[topic];
    });
    _upsertConfig("examAntiCheat", JSON.stringify(clean));
    return {success:true,examAntiCheat:clean};
  } catch(e) { return {success:false,message:e.message}; }
}

function saveExamQuestionCounts(adminUsername, counts) {
  if (!_isAdmin(adminUsername)) return {success:false,message:"ไม่มีสิทธิ์แก้ไขการตั้งค่า"};
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return {success:false,message:"รูปแบบจำนวนข้อสอบไม่ถูกต้อง"};
  var clean = {};
  try {
    Object.keys(counts).forEach(function(topic) {
      var value = Number(counts[topic]);
      if (!topic || !isFinite(value) || Math.floor(value) !== value || value < 0 || value > 10000)
        throw new Error("จำนวนข้อสอบต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 10000");
      if (value > 0) clean[topic] = value;
    });
    _upsertConfig("examQuestionCounts", JSON.stringify(clean));
    return {success:true,examQuestionCounts:clean};
  } catch(e) { return {success:false,message:e.message}; }
}

function saveExamConfig(cfg) {
  try {
    _upsertConfig("passPercent",    cfg.passPercent);
    _upsertConfig("examOpen",       cfg.examOpen);
    _upsertConfig("maxViolations",  cfg.maxViolations || 3);
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

function saveCertConfig(certCfg) {
  try {
    _upsertConfig("certEnabled",  certCfg.certEnabled);
    _upsertConfig("certSlideId",  certCfg.slideId  || "");
    _upsertConfig("certFolderId", certCfg.folderId || "");
    return { success: true };
  } catch(e) { return { success: false, message: e.message }; }
}

// ============================================================
//  DATABASE
// ============================================================
function getDatabase() {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success: false, data: [] };
    var data = sheet.getDataRange().getValues();
    var tz   = Session.getScriptTimeZone();
    var out  = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0]).trim()) continue;
      // format date — รองรับทั้ง Date object และ string
      var dateVal = r[8];
      var dateStr = "";
      if (dateVal instanceof Date) {
        dateStr = Utilities.formatDate(dateVal, tz, "yyyy-MM-dd");
      } else {
        dateStr = String(dateVal).trim().split(" ")[0].split("T")[0]; // ตัด timestamp ออก
      }
      var timeVal = r[9];
      var timeStr = "";
      if (timeVal instanceof Date) {
        timeStr = Utilities.formatDate(timeVal, tz, "HH:mm");
      } else {
        timeStr = String(timeVal).trim();
      }
      // format percent — col G เก็บเป็นตัวเลขล้วน เช่น 95 → "95%"
      var pctRaw = r[6];
      var pctStr = "";
      if (typeof pctRaw === "number") {
        // ป้องกัน Sheets แปลง 95 → 0.95 ถ้า column format เป็น %
        var pctNum = pctRaw < 2 ? Math.round(pctRaw * 100) : Math.round(pctRaw);
        pctStr = pctNum + "%";
      } else {
        var pctClean = String(pctRaw).trim().replace(/%/g, "");
        var pctN = parseFloat(pctClean) || 0;
        if (pctN > 0 && pctN < 2) pctN = Math.round(pctN * 100);
        pctStr = Math.round(pctN) + "%";
      }
      out.push({
        rowIndex:   i+1,
        id:         r[0],
        name:       String(r[1]).trim(),
        username:   String(r[2]).trim(),
        branch:     String(r[3]).trim(),
        branchcode: String(r[4]).trim(),
        score:      parseFloat(r[5])||0,
        percent:    pctStr,
        status:     String(r[7]).trim(),
        date:       dateStr,
        time:       timeStr,
        examTitle:  String(r[10]||"").trim(),
        certUrl:    String(r[11]||"").trim(),
        certFileId: String(r[12]||"").trim()
      });
    }
    return { success: true, data: out };
  } catch(e) { return { success: false, data: [], message: e.message }; }
}

function _attemptSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("EXAM_SIGNING_SECRET");
  if (!secret) { secret = Utilities.getUuid() + Utilities.getUuid(); props.setProperty("EXAM_SIGNING_SECRET", secret); }
  return secret;
}
function _b64url(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, ""); }
function _attemptSignature(encodedPayload) {
  return _b64url(Utilities.computeHmacSha256Signature(encodedPayload, _attemptSecret(), Utilities.Charset.UTF_8));
}
function _makeAttemptToken(claims) {
  var encoded = _b64url(Utilities.newBlob(JSON.stringify(claims), "application/json").getBytes());
  return encoded + "." + _attemptSignature(encoded);
}
function _readAttemptToken(token) {
  var parts = String(token || "").split(".");
  if (parts.length !== 2 || !_constantTimeEqual(parts[1], _attemptSignature(parts[0]))) throw new Error("รหัสการสอบไม่ถูกต้อง");
  var encoded = parts[0]; while (encoded.length % 4) encoded += "=";
  var claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(encoded)).getDataAsString("UTF-8"));
  if (!claims || !claims.uid || !claims.title || !Array.isArray(claims.ids) || !claims.ids.length ||
      !claims.nonce || Number(claims.exp) < Date.now()) throw new Error("รหัสการสอบหมดอายุหรือไม่ถูกต้อง");
  return claims;
}
function _driveImageFileId(url) {
  url = String(url || "").trim();
  if (!/^https?:\/\/drive\.google\.com\//i.test(url)) return "";
  var pathMatch = url.match(/\/file\/d\/([A-Za-z0-9_-]+)/i);
  var queryMatch = url.match(/[?&]id=([A-Za-z0-9_-]+)/i);
  return pathMatch ? pathMatch[1] : (queryMatch ? queryMatch[1] : "");
}
function getExamQuestionImage(attemptToken, questionId) {
  try {
    var claims = _readAttemptToken(attemptToken), qid = String(questionId || "").trim();
    if (claims.ids.map(String).indexOf(qid) < 0) return {success:false,message:"ไม่พบข้อสอบใน attempt นี้"};
    var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
    if (!sheet) return {success:false,message:"ไม่พบชุดข้อสอบ"};
    var rows = sheet.getDataRange().getValues(), imageUrl = "";
    for (var i = 1; i < rows.length; i++) {
      // ใช้กติกาเดียวกับ _readQuestionData(): ถ้า column B ว่าง ให้ใช้เลขแถวเป็น ID สำรอง
      // เพื่อให้ข้อสอบ legacy ที่ไม่มี ID ยังโหลดภาพประกอบได้ตรงกับข้อที่กำลังทำ
      var rowId = String(rows[i][1] || i).trim();
      if (String(rows[i][0]).trim() === String(claims.title) && rowId === qid) {
        imageUrl = String(rows[i][8] || "").trim();
        break;
      }
    }
    var fileId = _driveImageFileId(imageUrl);
    if (!fileId) return {success:false,message:"ไม่พบไฟล์ภาพ Drive ของข้อนี้"};
    var file = DriveApp.getFileById(fileId);
    var blob = typeof file.getThumbnail === "function" ? file.getThumbnail() : null;
    if (!blob) blob = file.getBlob();
    var contentType = String(blob.getContentType() || "").toLowerCase();
    if (!/^image\/(jpeg|png|webp|gif)$/.test(contentType)) return {success:false,message:"ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ"};
    var bytes = blob.getBytes();
    if (!bytes || bytes.length > 3000000) return {success:false,message:"ภาพมีขนาดใหญ่เกินไปสำหรับแสดงผล"};
    return {success:true,dataUrl:"data:" + contentType + ";base64," + Utilities.base64Encode(bytes)};
  } catch(e) { return {success:false,message:e.message || String(e)}; }
}
function _constantTimeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var diff = 0; for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function _shuffleInPlace(items) {
  for (var i = items.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1)), tmp = items[i]; items[i] = items[j]; items[j] = tmp;
  }
  return items;
}
function startExamAttempt(username, examTitle) {
  try {
    var staff = _getStaffRecord(username);
    if (!staff) return {success:false,message:"ไม่พบผู้ใช้ กรุณาเข้าสู่ระบบใหม่"};
    var cfg = _readConfig();
    if (!(cfg.examOpen === true || String(cfg.examOpen).toLowerCase() === "true")) return {success:false,message:"ขณะนี้ปิดการสอบ"};
    var userQuestions = getQuestionsForUser(username);
    if (!userQuestions.success || userQuestions.topics.indexOf(String(examTitle)) < 0)
      return {success:false,message:"คุณไม่มีสิทธิ์เข้าสอบหัวข้อนี้"};
    var previous = getPassedExams(username), limits = previous.limits || {};
    if ((previous.passed || []).indexOf(examTitle) > -1) return {success:false,message:"คุณผ่านหัวข้อนี้แล้ว"};
    var limit = parseInt(limits[examTitle], 10) || 0, used = parseInt((previous.attempts || {})[examTitle], 10) || 0;
    if (limit > 0 && used >= limit) return {success:false,message:"คุณใช้สิทธิ์สอบหัวข้อนี้ครบแล้ว"};
    var qs = (userQuestions.grouped[examTitle] || []).slice();
    if (!qs.length) return {success:false,message:"ไม่พบข้อสอบในหัวข้อนี้"};
    var randomize = {}; try { randomize = JSON.parse(String(cfg.examRandomize || "{}")); } catch(e) {}
    var questionCounts = {}; try { questionCounts = JSON.parse(String(cfg.examQuestionCounts || "{}")); } catch(e) {}
    var requestedCount = parseInt(questionCounts[examTitle], 10) || 0;
    if (randomize[examTitle] === true) _shuffleInPlace(qs);
    if (requestedCount > 0 && requestedCount < qs.length) qs = qs.slice(0, requestedCount);
    var now = Date.now();
    var claims = {uid:staff.username,title:String(examTitle),ids:qs.map(function(q){return String(q.id);}),
      issued:now,exp:now + 6*60*60*1000,nonce:Utilities.getUuid().replace(/-/g, "")};
    return {success:true,attemptToken:_makeAttemptToken(claims),questions:qs,randomized:randomize[examTitle] === true};
  } catch(e) { return {success:false,message:e.message}; }
}
function _ensureDbHeaders(sheet) {
  var lastCol = sheet.getLastColumn() || 14;
  var hdr = sheet.getRange(1,1,1,Math.max(lastCol,14)).getValues()[0];
  var names = ["id","name","username","branch","branchcode","score","percent","status","date","time","examTitle","certUrl","certFileId","attemptId"];
  for (var i=0;i<names.length;i++) if (!hdr[i]) sheet.getRange(1,i+1).setValue(names[i]);
}
function _saveExamResultTrusted(result, attemptId) {
  var ss = getSpreadsheet(), sheet = ss.getSheetByName(SHEET_DATABASE);
  if (!sheet) { sheet = ss.insertSheet(SHEET_DATABASE); sheet.appendRow(["id","name","username","branch","branchcode","score","percent","status","date","time","examTitle","certUrl","certFileId","attemptId"]); }
  _ensureDbHeaders(sheet);
  var now = new Date(), dateStr = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyy-MM-dd"), timeStr = Utilities.formatDate(now, Session.getScriptTimeZone(), "HH:mm");
  var nextId = sheet.getLastRow(), rowIndex = nextId + 1;
  sheet.appendRow([nextId,result.name,result.username,result.branch,result.branchcode,result.score,result.percent,result.status,dateStr,timeStr,result.examTitle,"","",attemptId]);
  var certUrl = "", cfg = _readConfig(), certOn = cfg.certEnabled === true || String(cfg.certEnabled).toLowerCase() === "true";
  if (certOn && result.status === "ผ่าน") {
    try { var cr = _generateCert({rowIndex:rowIndex,name:result.name,username:result.username,branch:result.branch,
      branchcode:result.branchcode,percent:result.percent+"%",date:dateStr,examTitle:result.examTitle}); if (cr.success) certUrl = cr.url; } catch(e) {}
  }
  return {success:true,certUrl:certUrl};
}
function submitExamAttempt(payload) {
  var lock = LockService.getScriptLock(), locked = false;
  try {
    payload = payload || {};
    var claims = _readAttemptToken(payload.attemptToken);
    var staff = _getStaffRecord(claims.uid);
    if (!staff) return {success:false,message:"ไม่พบผู้ใช้สำหรับ attempt นี้"};
    var answers = payload.answers || {}, answerKeys = Object.keys(answers), expected = claims.ids;
    if (answerKeys.length !== expected.length) return {success:false,message:"จำนวนคำตอบไม่ตรงกับข้อสอบ"};
    var submitted = {};
    answerKeys.forEach(function(k){ submitted[String(k)] = parseInt(answers[k],10); });
    for (var i=0;i<expected.length;i++) {
      var id = String(expected[i]);
      if (!Object.prototype.hasOwnProperty.call(submitted,id) || submitted[id] < 1 || submitted[id] > 4 || isNaN(submitted[id]))
        return {success:false,message:"คำตอบไม่ครบหรือไม่ถูกต้อง"};
    }
    var all = _readQuestionData(true);
    if (!all.success) return {success:false,message:"อ่านข้อมูลข้อสอบไม่สำเร็จ"};
    var byId = {};
    (all.grouped[claims.title] || []).forEach(function(q){byId[String(q.id)] = q;});
    var correct = 0, logAnswers = [];
    for (var qn=0; qn<expected.length; qn++) {
      var qid = String(expected[qn]), q = byId[qid];
      if (!q) return {success:false,message:"ชุดข้อสอบมีการเปลี่ยนแปลง กรุณาเริ่มสอบใหม่"};
      var selected = submitted[qid], isRight = selected === Number(q.answer);
      if (isRight) correct++;
      var opts = [q.opt1,q.opt2,q.opt3,q.opt4];
      logAnswers.push({qId:qid,question:q.question,selected:selected,
        selectedText:"ข้อ "+selected+": "+(opts[selected-1]||""),correctNum:q.answer,
        correctText:"ข้อ "+q.answer+": "+(opts[q.answer-1]||""),isRight:isRight});
    }
    lock.waitLock(15000); locked = true;
    var db = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (db && db.getLastRow() > 1) {
      var lastCol = db.getLastColumn(), rows = db.getRange(2,1,db.getLastRow()-1,Math.max(14,lastCol)).getValues();
      for (var d=0; d<rows.length; d++) if (String(rows[d][13] || "") === claims.nonce)
        return {success:false,message:"attempt นี้ถูกส่งไปแล้ว"};
    }
    var cfg = _readConfig(), passPercent = parseFloat(cfg.passPercent) || 70;
    var passed = correct / expected.length * 100 >= passPercent;
    var pct = Math.round(correct / expected.length * 100);
    var scoreMap = {}; try { scoreMap = JSON.parse(String(cfg.examScores || "{}")); } catch(e) {}
    var pointPerQ = parseFloat(scoreMap[claims.title]) || 0;
    var score = pointPerQ > 0 ? Math.round(correct * pointPerQ * 10) / 10 : pct;
    var status = passed ? "ผ่าน" : "ไม่ผ่าน";
    var result = {name:staff.name,username:staff.username,branch:staff.branch,branchcode:staff.branchcode,
      score:score,percent:pct,status:status,examTitle:claims.title};
    var saved = _saveExamResultTrusted(result, claims.nonce);
    var log = {username:staff.username,name:staff.name,branch:staff.branch,branchcode:staff.branchcode,
      examTitle:claims.title,status:status,percent:pct+"%",answers:logAnswers};
    var logSaved = _saveAnswerLogTrusted(log);
    return {success:true,score:score,percent:pct,status:status,correctCount:correct,total:expected.length,
      pointPerQuestion:pointPerQ,scoreLabel:pointPerQ>0?(score+" / "+(expected.length*pointPerQ)+" คะแนน"):(pct+"%"),
      passPercent:passPercent,certUrl:saved.certUrl || "",answerLogSaved:!!logSaved.success};
  } catch(e) { return {success:false,message:e.message || String(e)}; }
  finally { if (locked) lock.releaseLock(); }
}
function saveExamResult() { return {success:false,message:"ปิดใช้งานแล้ว กรุณาส่งผลผ่าน submitExamAttempt"}; }

// ============================================================
//  ★ NEW: ANSWER LOG — ชีท "Save"
//
//  Columns:
//    A: logId     B: username   C: name        D: branch
//    E: branchcode  F: examTitle  G: date       H: time
//    I: status    J: percent
//    K onwards: Q{n}_id | Q{n}_question | Q{n}_selected | Q{n}_correct | Q{n}_isRight
//
//  เก็บ dynamic columns ตามจำนวนข้อสอบจริง
// ============================================================

/**
 * saveAnswerLog — บันทึกคำตอบรายข้อของผู้สอบ
 * @param {Object} logData {
 *   username, name, branch, branchcode, examTitle, status, percent,
 *   answers: [ { qId, question, selected, selectedText, correctNum, correctText, isRight } ]
 * }
 */
function _saveAnswerLogTrusted(logData) {
  try {
    var ss    = getSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_SAVE);

    var now      = new Date();
    var dateStr  = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyy-MM-dd");
    var timeStr  = Utilities.formatDate(now, Session.getScriptTimeZone(), "HH:mm:ss");
    var answers  = logData.answers || [];
    var numQ     = answers.length;

    // ── สร้าง / ตรวจ headers ──────────────────────────────
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_SAVE);
    }

    // สร้าง header row ถ้ายังว่าง หรือจำนวน col น้อยเกิน
    var neededCols = 10 + numQ * 5;  // 10 base cols + 5 cols per question
    var currentCols = sheet.getLastColumn() || 0;
    var lastRow     = sheet.getLastRow()    || 0;

    if (lastRow === 0) {
      // สร้าง header
      var hdr = ["logId","username","name","branch","branchcode","examTitle","date","time","status","percent"];
      for (var qi = 0; qi < numQ; qi++) {
        var n = qi + 1;
        hdr.push("Q"+n+"_id","Q"+n+"_คำถาม","Q"+n+"_ที่เลือก","Q"+n+"_เฉลย","Q"+n+"_ผลลัพธ์");
      }
      sheet.appendRow(hdr);
    } else if (currentCols < neededCols) {
      // ขยาย header เพิ่ม Q columns ที่ขาด
      var existingCols = sheet.getRange(1, 1, 1, currentCols).getValues()[0];
      var addFrom = currentCols + 1;
      var existingQCount = Math.floor((currentCols - 10) / 5);
      for (var qi2 = existingQCount; qi2 < numQ; qi2++) {
        var n2 = qi2 + 1;
        var colStart = 10 + qi2 * 5 + 1;
        sheet.getRange(1, colStart, 1, 5).setValues([[
          "Q"+n2+"_id","Q"+n2+"_คำถาม","Q"+n2+"_ที่เลือก","Q"+n2+"_เฉลย","Q"+n2+"_ผลลัพธ์"
        ]]);
      }
    }

    // ── สร้าง data row ────────────────────────────────────
    var logId = sheet.getLastRow(); // auto increment
    var row = [
      logId,
      logData.username  || "",
      logData.name      || "",
      logData.branch    || "",
      logData.branchcode|| "",
      logData.examTitle || "",
      dateStr, timeStr,
      logData.status    || "",
      logData.percent   || ""
    ];

    answers.forEach(function(a) {
      row.push(
        String(a.qId    || ""),
        String(a.question      || "").substring(0, 200),  // ตัดไม่เกิน 200 ตัว
        a.selectedText  || ("ข้อ " + a.selected),
        a.correctText   || ("ข้อ " + a.correctNum),
        a.isRight ? "✅ ถูก" : "❌ ผิด"
      );
    });

    sheet.appendRow(row);
    return { success: true, logId: logId };
  } catch(e) {
    return { success: false, message: e.message };
  }
}

/**
 * getAnswerLogByUser — ดึง log คำตอบของ user คนเดียว
 * ส่งคืน array ของ log พร้อม answers parsed
 */
function getAnswerLogByUser(adminUsername, username) {
  if (!_isAdmin(adminUsername)) return {success:false,data:[],message:"ไม่มีสิทธิ์ดูประวัติคำตอบ"};
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_SAVE);
    if (!sheet || sheet.getLastRow() < 2) return { success: true, data: [] };

    var data = sheet.getDataRange().getValues();
    var hdr  = data[0];
    var out  = [];

    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[1]).trim() !== String(username).trim()) continue;

      var log = {
        logId:     r[0],
        username:  String(r[1]).trim(),
        name:      String(r[2]).trim(),
        branch:    String(r[3]).trim(),
        branchcode:String(r[4]).trim(),
        examTitle: String(r[5]).trim(),
        date:      String(r[6]).trim(),
        time:      String(r[7]).trim(),
        status:    String(r[8]).trim(),
        percent:   String(r[9]).trim(),
        answers:   []
      };

      // parse Q cols
      for (var c = 10; c < hdr.length; c += 5) {
        if (!hdr[c]) break;
        log.answers.push({
          qId:          String(r[c]   || "").trim(),
          question:     String(r[c+1] || "").trim(),
          selected:     String(r[c+2] || "").trim(),
          correct:      String(r[c+3] || "").trim(),
          result:       String(r[c+4] || "").trim()
        });
      }
      out.push(log);
    }
    return { success: true, data: out };
  } catch(e) { return { success: false, data: [], message: e.message }; }
}

/**
 * getAnswerLogByExamAndUser — ดึง log ล่าสุดของ user + examTitle
 */
function getAnswerLogByExamAndUser(adminUsername, username, examTitle) {
  if (!_isAdmin(adminUsername)) return {success:false,data:null,message:"ไม่มีสิทธิ์ดูประวัติคำตอบ"};
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_SAVE);
    if (!sheet || sheet.getLastRow() < 2) return { success: true, data: null };

    var data = sheet.getDataRange().getValues();
    var hdr  = data[0];
    var found = null;

    // วนจากล่างขึ้น เพื่อเอาอันล่าสุด
    for (var i = data.length - 1; i >= 1; i--) {
      var r = data[i];
      if (String(r[1]).trim() !== String(username).trim()) continue;
      if (String(r[5]).trim() !== String(examTitle).trim()) continue;

      found = {
        logId:     r[0],
        username:  String(r[1]).trim(),
        name:      String(r[2]).trim(),
        branch:    String(r[3]).trim(),
        examTitle: String(r[5]).trim(),
        date:      String(r[6]).trim(),
        time:      String(r[7]).trim(),
        status:    String(r[8]).trim(),
        percent:   String(r[9]).trim(),
        answers:   []
      };

      for (var c = 10; c < hdr.length; c += 5) {
        if (!hdr[c]) break;
        found.answers.push({
          qId:      String(r[c]   || "").trim(),
          question: String(r[c+1] || "").trim(),
          selected: String(r[c+2] || "").trim(),
          correct:  String(r[c+3] || "").trim(),
          result:   String(r[c+4] || "").trim()
        });
      }
      break;
    }
    return { success: true, data: found };
  } catch(e) { return { success: false, data: null, message: e.message }; }
}

// ============================================================
//  ★ NEW: ANSWER ANALYSIS
//  วิเคราะห์ว่าข้อไหนตอบผิดมาก/น้อย ควรปรับปรุงหรือไม่
// ============================================================

/**
 * getAnswerAnalysis — วิเคราะห์อัตราการตอบถูก/ผิดรายข้อ
 * ส่งคืน { success, topics: [ { title, questions: [ {...stats} ] } ] }
 */
function getAnswerAnalysis() {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_SAVE);
    if (!sheet || sheet.getLastRow() < 2) {
      return { success: true, topics: [], totalResponses: 0 };
    }

    var data = sheet.getDataRange().getValues();
    var hdr  = data[0];

    // ── 1. รวบรวม stats รายข้อ: { qId: { question, correct, total, examTitle } }
    var qStats = {};   // key = qId
    var totalResponses = 0;

    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0]).trim()) continue;
      totalResponses++;
      var examTitle = String(r[5]).trim();

      for (var c = 10; c < hdr.length; c += 5) {
        if (!hdr[c] || !r[c]) break;
        var qId       = String(r[c]  || "").trim();
        var question  = String(r[c+1]|| "").trim();
        var isRight   = String(r[c+4]|| "").indexOf("✅") > -1;

        if (!qId) continue;
        if (!qStats[qId]) {
          qStats[qId] = { qId: qId, question: question, examTitle: examTitle, correct: 0, total: 0 };
        }
        qStats[qId].total++;
        if (isRight) qStats[qId].correct++;
      }
    }

    // ── 2. จัด group ตาม examTitle ─────────────────────────
    var topicMap = {};
    Object.keys(qStats).forEach(function(qId) {
      var s = qStats[qId];
      var t = s.examTitle || "ไม่ระบุ";
      if (!topicMap[t]) topicMap[t] = [];
      var pct = s.total > 0 ? Math.round(s.correct / s.total * 100) : 0;

      // จัดระดับ
      var level, levelColor, advice;
      if (pct >= 80) {
        level = "ดีมาก"; levelColor = "#059669";
        advice = "คำถามข้อนี้อยู่ในระดับที่เหมาะสม ผู้สอบเข้าใจดี";
      } else if (pct >= 60) {
        level = "พอใช้"; levelColor = "#d97706";
        advice = "ควรทบทวนเนื้อหาที่เกี่ยวข้องกับคำถามนี้ในสื่อการเรียน";
      } else if (pct >= 40) {
        level = "ควรปรับปรุง"; levelColor = "#dc2626";
        advice = "ผู้สอบส่วนใหญ่ตอบผิด ควรพิจารณาปรับคำถามหรือเพิ่มการอบรม";
      } else {
        level = "ต้องแก้ไขด่วน"; levelColor = "#7f1d1d";
        advice = "อัตราผิดสูงมาก ควรตรวจสอบความถูกต้องของเฉลยหรือปรับปรุงคำถามใหม่";
      }

      topicMap[t].push({
        qId:       s.qId,
        question:  s.question,
        correct:   s.correct,
        total:     s.total,
        pct:       pct,
        level:     level,
        levelColor:levelColor,
        advice:    advice
      });
    });

    // ── 3. เรียงลำดับแต่ละ topic ตาม pct จากน้อย→มาก ──────
    var topics = Object.keys(topicMap).map(function(t) {
      var qs = topicMap[t].sort(function(a,b){ return a.pct - b.pct; });
      var totalCorrect = qs.reduce(function(s,q){ return s + q.correct; }, 0);
      var totalAns     = qs.reduce(function(s,q){ return s + q.total;   }, 0);
      var overallPct   = totalAns > 0 ? Math.round(totalCorrect / totalAns * 100) : 0;
      return {
        title:       t,
        questions:   qs,
        overallPct:  overallPct,
        totalAns:    totalAns,
        needsAttention: qs.filter(function(q){ return q.pct < 60; }).length
      };
    });

    return { success: true, topics: topics, totalResponses: totalResponses };
  } catch(e) {
    return { success: false, topics: [], message: e.message };
  }
}

// ============================================================
//  ★ REPORT DATA — หน้ารายงานการสอบ
// ============================================================
function getReportData() {
  try {
    var ss        = getSpreadsheet();
    var tz        = Session.getScriptTimeZone();
    var loginSheet = ss.getSheetByName(SHEET_LOGIN);
    var dbSheet    = ss.getSheetByName(SHEET_DATABASE);
    var saveSheet  = ss.getSheetByName(SHEET_SAVE);

    // ── พนักงานทั้งหมด (role=employee) พร้อม brand+allowedTopics ─
    var employees = [];
    if (loginSheet) {
      var lRows = loginSheet.getDataRange().getValues();
      for (var i = 1; i < lRows.length; i++) {
        var lr = lRows[i];
        if (!String(lr[0]).trim()) continue;
        var role = String(lr[5]||"employee").trim().toLowerCase();
        if (role === "admin") continue;
        var at = [];
        try { at = JSON.parse(String(lr[7]||"[]")); } catch(e2) {}
        employees.push({
          username:      String(lr[0]).trim(),
          name:          String(lr[2]).trim(),
          branch:        String(lr[3]).trim(),
          branchcode:    String(lr[4]).trim(),
          brand:         String(lr[6]||"").trim(),
          allowedTopics: at
        });
      }
    }

    // ── ผลสอบจาก Database ─────────────────────────────────────
    var dbRows = [];
    if (dbSheet && dbSheet.getLastRow() > 1) {
      var dbData = dbSheet.getDataRange().getValues();
      for (var d = 1; d < dbData.length; d++) {
        var dr = dbData[d];
        if (!String(dr[0]).trim()) continue;
        var dv = dr[8]; var ds = "";
        if (dv instanceof Date) ds = Utilities.formatDate(dv, tz, "yyyy-MM-dd");
        else { ds = String(dv).trim().split("T")[0].split(" ")[0]; }
        var tv = dr[9]; var ts = "";
        if (tv instanceof Date) ts = Utilities.formatDate(tv, tz, "HH:mm");
        else ts = String(tv).trim();
        var pctRaw2 = dr[6];
        var pctStr2 = "";
        if (typeof pctRaw2 === "number") {
          var pn2 = pctRaw2 < 2 ? Math.round(pctRaw2 * 100) : Math.round(pctRaw2);
          pctStr2 = pn2 + "%";
        } else {
          var pc2 = parseFloat(String(pctRaw2).replace(/%/g,"")) || 0;
          if (pc2 > 0 && pc2 < 2) pc2 = Math.round(pc2 * 100);
          pctStr2 = Math.round(pc2) + "%";
        }
        dbRows.push({
          username:  String(dr[2]).trim(),
          name:      String(dr[1]).trim(),
          branch:    String(dr[3]).trim(),
          score:     parseFloat(dr[5])||0,
          percent:   pctStr2,
          status:    String(dr[7]).trim(),
          date:      ds,
          time:      ts,
          examTitle: String(dr[10]||"").trim()
        });
      }
    }

    // ── top-3 wrong questions จาก Save sheet ──────────────────
    var qStats = {};
    if (saveSheet && saveSheet.getLastRow() > 1) {
      var sData = saveSheet.getDataRange().getValues();
      var sHdr  = sData[0];
      for (var si = 1; si < sData.length; si++) {
        var sr = sData[si];
        if (!String(sr[0]).trim()) continue;
        var et = String(sr[5]).trim();
        for (var sc = 10; sc < sHdr.length; sc += 5) {
          if (!sHdr[sc] || !sr[sc]) break;
          var qId  = String(sr[sc]||"").trim();
          var qTxt = String(sr[sc+1]||"").trim();
          var ok   = String(sr[sc+4]||"").indexOf("✅") > -1;
          if (!qId) continue;
          if (!qStats[qId]) qStats[qId] = { qId:qId, question:qTxt, examTitle:et, correct:0, total:0 };
          qStats[qId].total++;
          if (ok) qStats[qId].correct++;
        }
      }
    }
    // จัด top-3 ผิดมากสุด per topic
    var wrongByTopic = {};
    Object.keys(qStats).forEach(function(qId) {
      var s = qStats[qId];
      var t = s.examTitle || "ไม่ระบุ";
      if (!wrongByTopic[t]) wrongByTopic[t] = [];
      wrongByTopic[t].push({ qId:s.qId, question:s.question, correct:s.correct, total:s.total,
        wrongPct: s.total > 0 ? Math.round((s.total-s.correct)/s.total*100) : 0 });
    });
    Object.keys(wrongByTopic).forEach(function(t) {
      wrongByTopic[t].sort(function(a,b){ return b.wrongPct - a.wrongPct; });
      wrongByTopic[t] = wrongByTopic[t].slice(0,3);
    });

    return {
      success:      true,
      employees:    employees,
      dbRows:       dbRows,
      wrongByTopic: wrongByTopic
    };
  } catch(e) {
    return { success: false, message: e.message, employees:[], dbRows:[], wrongByTopic:{} };
  }
}
function _getToken() { return ScriptApp.getOAuthToken(); }

function _apiGet(url) {
  var res = UrlFetchApp.fetch(url, { headers: { Authorization: "Bearer " + _getToken() }, muteHttpExceptions: true });
  return JSON.parse(res.getContentText());
}
function _apiPost(url, payload) {
  var res = UrlFetchApp.fetch(url, { method:"post", headers:{ Authorization:"Bearer "+_getToken(), "Content-Type":"application/json" }, payload:JSON.stringify(payload), muteHttpExceptions:true });
  return JSON.parse(res.getContentText());
}
function _apiPatch(url, payload) {
  var res = UrlFetchApp.fetch(url, { method:"patch", headers:{ Authorization:"Bearer "+_getToken(), "Content-Type":"application/json" }, payload:JSON.stringify(payload), muteHttpExceptions:true });
  return JSON.parse(res.getContentText());
}
function _apiDelete(url) {
  UrlFetchApp.fetch(url, { method:"delete", headers:{ Authorization:"Bearer "+_getToken() }, muteHttpExceptions:true });
}

function _copyFile(fileId, fileName, folderId) {
  var res = _apiPost("https://www.googleapis.com/drive/v3/files/" + fileId + "/copy", { name:fileName, parents:[folderId] });
  if (!res.id) throw new Error("Copy file failed: " + JSON.stringify(res));
  return res.id;
}

function _replaceSlidePlaceholders(presentationId, replacements) {
  var requests = [];
  Object.keys(replacements).forEach(function(ph) {
    requests.push({ replaceAllText:{ containsText:{ text:ph, matchCase:false }, replaceText:replacements[ph] } });
  });
  var res = _apiPost("https://slides.googleapis.com/v1/presentations/" + presentationId + ":batchUpdate", { requests:requests });
  if (res.error) throw new Error("Slides batchUpdate failed: " + res.error.message);
}

function _exportAsPdf(fileId) {
  var res = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + fileId + "/export?mimeType=application/pdf",
    { headers:{ Authorization:"Bearer "+_getToken() }, muteHttpExceptions:true }
  );
  if (res.getResponseCode() !== 200) throw new Error("Export PDF failed: " + res.getContentText());
  return res.getBlob().setName("cert.pdf");
}

function _uploadPdf(pdfBlob, fileName, folderId) {
  var metadata = { name:fileName+".pdf", mimeType:"application/pdf", parents:[folderId] };
  var boundary = "----CertBoundary";
  var body = "--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(metadata)+"\r\n--"+boundary+"\r\nContent-Type: application/pdf\r\n\r\n";
  var bodyBytes = Utilities.newBlob(body).getBytes();
  var pdfBytes  = pdfBlob.getBytes();
  var endBytes  = Utilities.newBlob("\r\n--"+boundary+"--").getBytes();
  var fullBytes = bodyBytes.concat(pdfBytes).concat(endBytes);
  var res = UrlFetchApp.fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    { method:"post", headers:{ Authorization:"Bearer "+_getToken(), "Content-Type":"multipart/related; boundary="+boundary }, payload:Utilities.newBlob(fullBytes).getBytes(), muteHttpExceptions:true }
  );
  var json = JSON.parse(res.getContentText());
  if (!json.id) throw new Error("Upload PDF failed: " + JSON.stringify(json));
  return json.id;
}

function _setPublicRead(fileId) {
  _apiPost("https://www.googleapis.com/drive/v3/files/"+fileId+"/permissions", { role:"reader", type:"anyone" });
}

function _trashFile(fileId) {
  try { _apiPatch("https://www.googleapis.com/drive/v3/files/"+fileId, { trashed:true }); } catch(e) {}
}

function _deleteOldCerts(fileName, folderId) {
  try {
    var q = encodeURIComponent("name='"+fileName+".pdf' and '"+folderId+"' in parents and trashed=false");
    var res = _apiGet("https://www.googleapis.com/drive/v3/files?q="+q+"&fields=files(id)");
    if (res.files) res.files.forEach(function(f){ _trashFile(f.id); });
  } catch(e) {}
}

function _generateCert(data) {
  var cfg      = _readConfig();
  var slideId  = String(cfg["certSlideId"]  || DEFAULT_SLIDE_ID).trim();
  var folderId = String(cfg["certFolderId"] || DEFAULT_FOLDER_ID).trim();
  if (!slideId)  return { success:false, message:"ยังไม่ได้ตั้งค่า Slide ID" };
  if (!folderId) return { success:false, message:"ยังไม่ได้ตั้งค่า Folder ID" };

  var fileName = "เกียรติบัตร_" + data.name + "_" + (data.examTitle||"") + "_" + data.date.replace(/-/g,"");
  _deleteOldCerts(fileName, folderId);
  var copyId = _copyFile(slideId, fileName, folderId);
  _replaceSlidePlaceholders(copyId, {
    "{{ชื่อ}}":         data.name       || "",
    "{{สาขา}}":         data.branch     || "",
    "{{รหัสสาขา}}":     data.branchcode || "",
    "{{คะแนน}}":        data.percent    || "",
    "{{วันที่}}":       data.date       || "",
    "{{หัวข้อสอบ}}":    data.examTitle  || ""
  });
  var pdfBlob = _exportAsPdf(copyId);
  var pdfId   = _uploadPdf(pdfBlob, fileName, folderId);
  _setPublicRead(pdfId);
  _trashFile(copyId);
  var pdfUrl = "https://drive.google.com/file/d/" + pdfId + "/view";
  if (data.rowIndex) {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (sheet) {
      _ensureDbHeaders(sheet);
      sheet.getRange(data.rowIndex, 12).setValue(pdfUrl);
      sheet.getRange(data.rowIndex, 13).setValue(pdfId);
    }
  }
  return { success:true, url:pdfUrl, fileId:pdfId };
}

function generateCertificateForRow(rowIndex) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success:false, message:"ไม่พบชีท Database" };
    var r = sheet.getRange(rowIndex,1,1,13).getValues()[0];
    if (!String(r[0]).trim()) return { success:false, message:"ไม่พบข้อมูลในแถวนี้" };
    return _generateCert({
      rowIndex:   rowIndex,
      name:       String(r[1]).trim(),
      username:   String(r[2]).trim(),
      branch:     String(r[3]).trim(),
      branchcode: String(r[4]).trim(),
      percent:    String(r[6]).trim(),
      date:       String(r[8]).trim(),
      examTitle:  String(r[10]||"").trim()
    });
  } catch(e) { return { success:false, message:e.message }; }
}

function searchCertificates(keyword) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success:true, data:[] };
    var data = sheet.getDataRange().getValues();
    var kw   = String(keyword).trim().toLowerCase();
    var searchAll = (kw === "");
    var out  = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (!String(r[0]).trim()) continue;
      if (searchAll && String(r[7]).trim() !== "ผ่าน") continue;
      if (!searchAll) {
        if (String(r[1]).toLowerCase().indexOf(kw) === -1 &&
            String(r[2]).toLowerCase().indexOf(kw) === -1) continue;
      }
      out.push({
        rowIndex:   i+1, id:r[0],
        name:       String(r[1]).trim(), username:String(r[2]).trim(),
        branch:     String(r[3]).trim(), branchcode:String(r[4]).trim(),
        percent:    String(r[6]).trim(), status:String(r[7]).trim(),
        date:       String(r[8]).trim(), examTitle:String(r[10]||"").trim(),
        certUrl:    String(r[11]||"").trim(), certFileId:String(r[12]||"").trim()
      });
    }
    return { success:true, data:out };
  } catch(e) { return { success:false, data:[], message:e.message }; }
}

function getMyCertificates(username) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success:true, data:[] };
    var data = sheet.getDataRange().getValues();
    var out  = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[2]).trim() !== String(username).trim()) continue;
      var url = String(r[11]||"").trim();
      if (!url) continue;
      out.push({
        rowIndex:  i+1, id:r[0],
        name:      String(r[1]).trim(), branch:String(r[3]).trim(),
        percent:   String(r[6]).trim(), status:String(r[7]).trim(),
        date:      String(r[8]).trim(), examTitle:String(r[10]||"").trim(),
        certUrl:   url, certFileId:String(r[12]||"").trim()
      });
    }
    return { success:true, data:out };
  } catch(e) { return { success:false, data:[], message:e.message }; }
}

function updateAndRegenerateCert(data) {
  try {
    var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
    if (!sheet) return { success:false, message:"ไม่พบชีท Database" };
    var rowIndex = parseInt(data.rowIndex);
    if (!rowIndex || rowIndex < 2) return { success:false, message:"rowIndex ไม่ถูกต้อง" };
    sheet.getRange(rowIndex,2).setValue(data.name);
    sheet.getRange(rowIndex,4).setValue(data.branch);
    sheet.getRange(rowIndex,5).setValue(data.branchcode||"");
    sheet.getRange(rowIndex,7).setValue(data.percent);
    sheet.getRange(rowIndex,9).setValue(data.date);
    var row = sheet.getRange(rowIndex,1,1,13).getValues()[0];
    return _generateCert({
      rowIndex:   rowIndex,
      name:       data.name,
      username:   String(row[2]).trim(),
      branch:     data.branch,
      branchcode: data.branchcode||String(row[4]).trim(),
      percent:    data.percent,
      date:       data.date,
      examTitle:  String(row[10]||"").trim()
    });
  } catch(e) { return { success:false, message:e.message }; }
}

// ============================================================
//  SETUP
// ============================================================
function setupSheets() {
  var ss = getSpreadsheet();
  var loginSheet = ss.getSheetByName(SHEET_LOGIN);
  if (!loginSheet) {
    loginSheet = ss.insertSheet(SHEET_LOGIN);
    loginSheet.appendRow(["staffKey","legacyUnused","name","branch","branchcode","role","brand","allowedTopics"]);
  }
  var qSheet = ss.getSheetByName(SHEET_QUESTION);
  if (!qSheet) {
    qSheet = ss.insertSheet(SHEET_QUESTION);
    qSheet.appendRow(["title","id","question","opt1","opt2","opt3","opt4","answer","video_detail"]);
    qSheet.appendRow(["การบริการลูกค้า",1,"ข้อใดคือหลักการบริการลูกค้าที่ดีที่สุด?","ตอบสนองรวดเร็ว","ทำตามคำสั่งเท่านั้น","รอให้ลูกค้าถามก่อน","ปฏิเสธงานยาก",1,""]);
    qSheet.appendRow(["การบริการลูกค้า",2,"เมื่อลูกค้าร้องเรียน ควรทำอย่างไรก่อน?","ชี้แจงข้อผิดพลาด","รับฟังและขอโทษ","โอนสายทันที","บันทึกและวางสาย",2,""]);
    qSheet.appendRow(["ความปลอดภัย",3,"อุปกรณ์ป้องกันส่วนบุคคลพื้นฐานคืออะไร?","หมวกนิรภัย","ถุงมือยาง","รองเท้าเซฟตี้","ทั้งหมดที่กล่าว",4,""]);
  }
  var dbSheet = ss.getSheetByName(SHEET_DATABASE);
  if (!dbSheet) {
    dbSheet = ss.insertSheet(SHEET_DATABASE);
    dbSheet.appendRow(["id","name","username","branch","branchcode","score","percent","status","date","time","examTitle","certUrl","certFileId"]);
  }
  // ★ NEW: สร้าง Save sheet
  var saveSheet = ss.getSheetByName(SHEET_SAVE);
  if (!saveSheet) {
    saveSheet = ss.insertSheet(SHEET_SAVE);
    saveSheet.appendRow(["logId","username","name","branch","branchcode","examTitle","date","time","status","percent"]);
  }
  _getConfigSheet();
  return "✅ สร้าง Sheets เรียบร้อยแล้ว (รวม Save sheet)";
}

// Run once after deploying this backend version to clear legacy password cells.
function migrateToNameBranchLogin() {
  var sheet = getSpreadsheet().getSheetByName(SHEET_LOGIN);
  if (!sheet) throw new Error("ไม่พบชีท login");
  sheet.getRange(1,1,1,8).setValues([["staffKey","legacyUnused","name","branch","branchcode","role","brand","allowedTopics"]]);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.getRange(2,2,lastRow-1,1).clearContent();
  return "ล้างช่องรหัสผ่านเดิมแล้ว; staffKey คอลัมน์ A และประวัติสอบเดิมยังคงเดิม";
}

function migrateQuestionSheet() {
  var sheet = getSpreadsheet().getSheetByName(SHEET_QUESTION);
  if (!sheet) return "ไม่พบชีท Question";
  var hdr = sheet.getRange(1,1,1,9).getValues()[0];
  if (String(hdr[0]).trim().toLowerCase() !== "title") {
    sheet.insertColumnBefore(1);
    sheet.getRange(1,1).setValue("title");
    var lastRow = sheet.getLastRow();
    for (var i = 2; i <= lastRow; i++) {
      sheet.getRange(i,1).setValue("ไม่มีหัวข้อ");
    }
    return "✅ Migration สำเร็จ: เพิ่ม column title แล้ว";
  }
  return "ชีทอยู่ในรูปแบบใหม่อยู่แล้ว";
}

function migrateDatabase() {
  var sheet = getSpreadsheet().getSheetByName(SHEET_DATABASE);
  if (!sheet) return "ไม่พบชีท Database";
  var lastCol = sheet.getLastColumn();
  if (lastCol < 11) {
    sheet.insertColumnAfter(10);
    sheet.getRange(1,11).setValue("examTitle");
    return "✅ Migration Database: เพิ่ม column examTitle แล้ว";
  }
  var hdr = sheet.getRange(1,1,1,lastCol).getValues()[0];
  if (String(hdr[10]).trim() !== "examTitle") {
    sheet.insertColumnAfter(10);
    sheet.getRange(1,11).setValue("examTitle");
    return "✅ Migration Database: insert examTitle สำเร็จ";
  }
  return "Database อยู่ในรูปแบบใหม่อยู่แล้ว";
}
