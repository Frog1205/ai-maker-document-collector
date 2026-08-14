(function () {
  "use strict";

  var config = window.AICH_DOCUMENT_CONFIG || {};
  var configured = /^https:\/\/.+\.supabase\.co$/.test(config.supabaseUrl || "") &&
    config.supabaseAnonKey && !config.supabaseAnonKey.startsWith("YOUR_");
  var client = configured && window.supabase
    ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey)
    : null;
  var selectedFile = null;
  var documents = [];

  var $ = function (id) { return document.getElementById(id); };
  var views = [$("setupView"), $("loginView"), $("dashboardView")];

  function show(view) {
    views.forEach(function (item) { item.hidden = item !== view; });
  }

  function toast(message, kind) {
    var node = $("toast");
    node.textContent = message;
    node.className = "toast " + (kind || "success");
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { node.hidden = true; }, 2800);
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  function formatTime(value) {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
    }).format(new Date(value));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function safeFileName(name) {
    var dot = name.lastIndexOf(".");
    var ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
    var stem = dot >= 0 ? name.slice(0, dot) : name;
    stem = stem.normalize("NFKC").replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    return (stem || "document") + ext;
  }

  function isAdmin(user) {
    return user && user.app_metadata && user.app_metadata.role === "admin";
  }

  function setBusy(button, busy, busyText, normalText) {
    button.disabled = busy;
    button.textContent = busy ? busyText : normalText;
  }

  async function boot() {
    bindEvents();
    if (!client) {
      show($("setupView"));
      return;
    }
    var result = await client.auth.getSession();
    var session = result.data.session;
    if (session && isAdmin(session.user)) {
      await enterDashboard(session.user);
    } else {
      if (session) await client.auth.signOut();
      show($("loginView"));
    }
  }

  function bindEvents() {
    $("togglePassword").addEventListener("click", function () {
      var input = $("passwordInput");
      var hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      this.textContent = hidden ? "隐藏" : "显示";
      this.setAttribute("aria-label", hidden ? "隐藏密码" : "显示密码");
    });

    $("loginForm").addEventListener("submit", login);
    $("logoutButton").addEventListener("click", logout);
    $("dropZone").addEventListener("click", function () { $("fileInput").click(); });
    $("fileInput").addEventListener("change", function () { chooseFile(this.files[0]); });
    $("clearFile").addEventListener("click", function () { chooseFile(null); });
    $("uploadForm").addEventListener("submit", uploadDocument);
    $("searchInput").addEventListener("input", renderDocuments);

    ["dragenter", "dragover"].forEach(function (name) {
      $("dropZone").addEventListener(name, function (event) {
        event.preventDefault();
        $("dropZone").classList.add("dragging");
      });
    });
    ["dragleave", "drop"].forEach(function (name) {
      $("dropZone").addEventListener(name, function (event) {
        event.preventDefault();
        $("dropZone").classList.remove("dragging");
      });
    });
    $("dropZone").addEventListener("drop", function (event) {
      chooseFile(event.dataTransfer.files[0]);
    });

    $("documentList").addEventListener("click", function (event) {
      var button = event.target.closest("button[data-action]");
      if (!button) return;
      var doc = documents.find(function (item) { return item.id === button.dataset.id; });
      if (!doc) return;
      if (button.dataset.action === "download") downloadDocument(doc, button);
      if (button.dataset.action === "delete") deleteDocument(doc, button);
    });
  }

  async function login(event) {
    event.preventDefault();
    var button = $("loginButton");
    var error = $("loginError");
    error.hidden = true;
    setBusy(button, true, "正在验证…", "进入文档台");
    var result = await client.auth.signInWithPassword({
      email: $("emailInput").value.trim(),
      password: $("passwordInput").value
    });
    setBusy(button, false, "正在验证…", "进入文档台");
    if (result.error) {
      error.textContent = "邮箱或密码不正确。";
      error.hidden = false;
      return;
    }
    if (!isAdmin(result.data.user)) {
      await client.auth.signOut();
      error.textContent = "该账号没有管理员权限。";
      error.hidden = false;
      return;
    }
    await enterDashboard(result.data.user);
  }

  async function enterDashboard(user) {
    $("accountEmail").textContent = user.email || "管理员";
    $("accountArea").hidden = false;
    show($("dashboardView"));
    await loadDocuments();
  }

  async function logout() {
    await client.auth.signOut();
    documents = [];
    $("accountArea").hidden = true;
    $("loginForm").reset();
    show($("loginView"));
  }

  function chooseFile(file) {
    if (file) {
      var ext = file.name.split(".").pop().toLowerCase();
      if (["doc", "docx"].indexOf(ext) === -1) {
        toast("只支持 .doc 或 .docx 文件", "error");
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        toast("文件不能超过 20 MB", "error");
        return;
      }
    }
    selectedFile = file || null;
    $("fileInput").value = "";
    $("selectedFile").hidden = !selectedFile;
    $("dropZone").hidden = !!selectedFile;
    $("uploadButton").disabled = !selectedFile;
    if (selectedFile) {
      $("selectedName").textContent = selectedFile.name;
      $("selectedSize").textContent = formatSize(selectedFile.size);
    }
  }

  async function uploadDocument(event) {
    event.preventDefault();
    if (!selectedFile) return;
    var button = $("uploadButton");
    var status = $("uploadStatus");
    var file = selectedFile;
    var extension = file.name.split(".").pop().toLowerCase();
    var path = new Date().toISOString().slice(0, 10) + "/" + crypto.randomUUID() + "-" + safeFileName(file.name);
    setBusy(button, true, "上传中…", "上传文档");
    status.textContent = "正在安全上传…";

    var upload = await client.storage.from("documents").upload(path, file, {
      cacheControl: "3600", upsert: false, contentType: file.type || (extension === "docx"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/msword")
    });
    if (upload.error) {
      setBusy(button, false, "上传中…", "上传文档");
      status.textContent = "";
      toast("上传失败，请稍后重试", "error");
      return;
    }

    var userResult = await client.auth.getUser();
    var insert = await client.from("documents").insert({
      name: file.name,
      file_path: path,
      size_bytes: file.size,
      mime_type: file.type || null,
      note: $("noteInput").value.trim() || null,
      uploaded_by: userResult.data.user.id
    }).select().single();

    if (insert.error) {
      await client.storage.from("documents").remove([path]);
      setBusy(button, false, "上传中…", "上传文档");
      status.textContent = "";
      toast("文档登记失败，文件未保留", "error");
      return;
    }

    documents.unshift(insert.data);
    $("noteInput").value = "";
    chooseFile(null);
    status.textContent = "";
    renderDocuments();
    toast("文档已收集");
  }

  async function loadDocuments() {
    $("documentList").innerHTML = '<div class="loading">正在读取文档…</div>';
    var result = await client.from("documents").select("*").order("created_at", { ascending: false });
    if (result.error) {
      $("documentList").innerHTML = '<div class="loading error-text">无法读取文档，请检查后台配置。</div>';
      return;
    }
    documents = result.data || [];
    renderDocuments();
  }

  function renderDocuments() {
    var query = $("searchInput").value.trim().toLowerCase();
    var filtered = documents.filter(function (doc) {
      return !query || (doc.name + " " + (doc.note || "")).toLowerCase().includes(query);
    });
    $("documentCount").textContent = documents.length;
    $("emptyState").hidden = documents.length !== 0;
    if (!documents.length) {
      $("documentList").innerHTML = "";
      return;
    }
    if (!filtered.length) {
      $("documentList").innerHTML = '<div class="loading">没有匹配的文档</div>';
      return;
    }
    $("documentList").innerHTML = filtered.map(function (doc) {
      var ext = doc.name.split(".").pop().toUpperCase();
      return '<article class="document-row">' +
        '<span class="file-badge">' + escapeHtml(ext) + '</span>' +
        '<span class="document-copy"><strong title="' + escapeHtml(doc.name) + '">' + escapeHtml(doc.name) + '</strong>' +
        '<small>' + formatSize(Number(doc.size_bytes) || 0) + ' · ' + formatTime(doc.created_at) + '</small>' +
        (doc.note ? '<p>' + escapeHtml(doc.note) + '</p>' : '') + '</span>' +
        '<span class="row-actions"><button type="button" data-action="download" data-id="' + doc.id + '">下载</button>' +
        '<button class="danger" type="button" data-action="delete" data-id="' + doc.id + '">删除</button></span>' +
        '</article>';
    }).join("");
  }

  async function downloadDocument(doc, button) {
    setBusy(button, true, "生成中…", "下载");
    var result = await client.storage.from("documents").createSignedUrl(doc.file_path, 60, { download: doc.name });
    setBusy(button, false, "生成中…", "下载");
    if (result.error) {
      toast("下载链接生成失败", "error");
      return;
    }
    var link = document.createElement("a");
    link.href = result.data.signedUrl;
    link.download = doc.name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function deleteDocument(doc, button) {
    if (!window.confirm("确定删除“" + doc.name + "”吗？此操作不可撤销。")) return;
    setBusy(button, true, "删除中…", "删除");
    var storageResult = await client.storage.from("documents").remove([doc.file_path]);
    if (storageResult.error) {
      setBusy(button, false, "删除中…", "删除");
      toast("文件删除失败", "error");
      return;
    }
    var rowResult = await client.from("documents").delete().eq("id", doc.id);
    if (rowResult.error) {
      setBusy(button, false, "删除中…", "删除");
      toast("记录删除失败，请刷新后重试", "error");
      return;
    }
    documents = documents.filter(function (item) { return item.id !== doc.id; });
    renderDocuments();
    toast("文档已删除");
  }

  boot().catch(function () {
    show($("loginView"));
    toast("初始化失败，请刷新重试", "error");
  });
})();
