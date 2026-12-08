/* Uouestudos uses browser-only storage. */
(() => {
  "use strict";

  // Chave usada para armazenar a comunidade no modo local.
  const DB_KEY = "uouestudos.local.v1";
  // Chave que identifica a conta conectada neste navegador.
  const SESSION_KEY = "uouestudos.session.v1";
  const SHEETS_SESSION_KEY = "uouestudos.sheets-session.v1";
  const PENDING_INVITE_KEY = "uouestudos.pending-invite.v1";
  const ADMIN_ACCESS_KEY = "UOUNET";
  let adminGateOpen = false;
  let adminGateKey = "";
  // Chave que guarda a preferência visual neste navegador.
  const THEME_KEY = "uouestudos.theme.v1";
  // Aplicação deliberadamente limitada ao armazenamento local deste navegador.
  const SHEETS_MODE = false;
  let sheetsReady = !SHEETS_MODE;
  let sheetsSyncStatus = "Conectando à Planilha Google...";
  let pendingSheetsSave = null;
  let sheetsSaveInProgress = false;
  // Mantém o tema escolhido e inicia no modo escuro quando ainda não há preferência.
  let currentTheme = localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = currentTheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", currentTheme === "light" ? "#f7f8fc" : "#0b0920");
  // Limite de tamanho de arquivos anexados (500 KB).
  const MAX_UPLOAD_BYTES = 500 * 1024;
  // Elemento da página onde são montadas as telas e a navegação principal.
  const root = document.getElementById("app");
  // Elemento separado onde são exibidas janelas modais.
  const modalRoot = document.getElementById("modal-root");
  // Estrutura vazia usada para iniciar ou recuperar o banco local.
  const emptyDB = { users: [], schools: [], posts: [], stories: [], reports: [], announcements: [] };
  // Carrega os dados salvos antes de renderizar as telas.
  let db = loadDB();
  // Guarda a aba selecionada na página de perfil.
  let profileTab = "posts";
  // Guarda a seção selecionada na página de ajuda.
  let helpTab = "announcements";
  // Guarda o termo digitado na busca de escolas.
  let schoolSearch = "";
  let studentSearch = "";
  let studentSearchOpen = false;

  // Lê e valida os dados persistidos no navegador.
  function loadDB() {
    if (SHEETS_MODE) {
      const value = window.UOU_SHEETS_INITIAL_DB || emptyDB;
      return { ...structuredCloneSafe(emptyDB), ...structuredCloneSafe(value) };
    }
    try {
      // Converte o JSON salvo; sem conteúdo, usa a estrutura inicial vazia.
      const value = JSON.parse(localStorage.getItem(DB_KEY) || "null");
      // Se não houver um objeto válido, devolve uma cópia dos dados vazios.
      if (!value || typeof value !== "object") return structuredCloneSafe(emptyDB);
      // Combina valores padrão com os dados existentes para manter campos novos compatíveis.
      return { ...structuredCloneSafe(emptyDB), ...value };
    } catch (error) {
      // Registra falhas de leitura e inicia com dados vazios para manter a aplicação utilizável.
      console.error("Não foi possível ler os dados locais.", error);
      return structuredCloneSafe(emptyDB);
    }
  }
  // Faz uma cópia profunda simples de dados serializáveis para evitar compartilhar referências.
  function structuredCloneSafe(value) { return JSON.parse(JSON.stringify(value)); }
  // Salva o banco atual no navegador e informa sucesso ou falha ao usuário.
  function saveDB() {
    if (SHEETS_MODE) {
      window.UOU_SHEETS_INITIAL_DB = structuredCloneSafe(db);
      queueSheetsSave();
      return true;
    }
    try {
      // Serializa todos os dados da aplicação antes de gravá-los.
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      // Informa ao fluxo chamador que o salvamento terminou com sucesso.
      return true;
    } catch (error) {
      // Informa no console e na interface quando o navegador não consegue armazenar os dados.
      console.error("Não foi possível salvar. O armazenamento local pode estar cheio.", error);
      notify("Não foi possível salvar: o armazenamento deste navegador pode estar cheio. Remova anexos antigos ou exporte seus dados antes de continuar.", "error");
      // Informa ao fluxo chamador que não deve tratar o salvamento como concluído.
      return false;
    }
  }
  function runSheetsMethod(method, ...args) {
    return new Promise((resolve, reject) => {
      if (!SHEETS_MODE || !window.google?.script?.run) {
        reject(new Error("O serviço Google Sheets só está disponível na versão publicada pelo Apps Script."));
        return;
      }
      const runner = window.google.script.run
        .withSuccessHandler(resolve)
        .withFailureHandler(error => reject(new Error(error?.message || "Falha ao acessar o Apps Script.")));
      runner[method](...args);
    });
  }
  function setSheetsSession(authentication) {
    localStorage.setItem(SESSION_KEY, authentication.user.id);
    localStorage.setItem(SHEETS_SESSION_KEY, authentication.token);
    window.UOU_SHEETS_INITIAL_DB = structuredCloneSafe(authentication.database);
    db = loadDB();
    sheetsReady = true;
    sheetsSyncStatus = "Conectado à Planilha Google";
  }
  function updateSheetsSyncStatus(message) {
    sheetsSyncStatus = message;
    const status = document.querySelector("[data-sheets-status]");
    if (status) status.textContent = message;
  }
  function queueSheetsSave() {
    const user = currentUser();
    const token = localStorage.getItem(SHEETS_SESSION_KEY);
    if (!user || !token) {
      updateSheetsSyncStatus("Entre novamente para sincronizar com a Planilha Google.");
      return;
    }
    pendingSheetsSave = { snapshot: structuredCloneSafe(db), token, userId: user.id };
    updateSheetsSyncStatus("Sincronizando com a Planilha Google...");
    sendNextSheetsSave();
  }
  function sendNextSheetsSave() {
    if (sheetsSaveInProgress || !pendingSheetsSave) return;
    const request = pendingSheetsSave;
    pendingSheetsSave = null;
    sheetsSaveInProgress = true;
    runSheetsMethod("saveDatabase", request.token, request.userId, request.snapshot)
      .then(() => {
        sheetsSaveInProgress = false;
        if (pendingSheetsSave) sendNextSheetsSave();
        else updateSheetsSyncStatus("Sincronizado com a Planilha Google");
      })
      .catch(error => {
        sheetsSaveInProgress = false;
        console.error("Não foi possível sincronizar com a Planilha Google.", error);
        updateSheetsSyncStatus("Falha ao sincronizar com a Planilha Google.");
        notify("Não foi possível salvar na Planilha Google. A alteração ainda não foi salva; tente novamente antes de recarregar.", "error");
        if (pendingSheetsSave) sendNextSheetsSave();
      });
  }
  function initializeSheetsMode() {
    const token = localStorage.getItem(SHEETS_SESSION_KEY);
    const userId = localStorage.getItem(SESSION_KEY);
    if (!token || !userId) {
      localStorage.removeItem(SHEETS_SESSION_KEY);
      sheetsReady = true;
      render();
      return;
    }
    runSheetsMethod("getDatabase", token, userId)
      .then(database => {
        window.UOU_SHEETS_INITIAL_DB = structuredCloneSafe(database);
        sheetsReady = true;
        sheetsSyncStatus = "Conectado à Planilha Google";
        render();
      })
      .catch(error => {
        console.error("Não foi possível recuperar a sessão do Apps Script.", error);
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SHEETS_SESSION_KEY);
        sheetsReady = true;
        sheetsSyncStatus = "Faça login para acessar a Planilha Google.";
        if (!["login", "register"].includes(routeParts()[0])) setRoute("/login");
        render();
      });
  }
  // Adiciona a conta atual à escola ou registra uma solicitação que aguarda aprovação.
  function joinSchool(school) {
    // Recupera a conta ativa para aplicar a associação ao usuário correto.
    const user = currentUser();
    // Impede entrada em escola inexistente ou duplicação de associação.
    if (!school || isMember(school, user)) return false;
    // Se a escola exige aprovação, registra a conta na lista de solicitações pendentes.
    if (school.requireApproval && !canAdmin(school, user)) {
      // Inicializa a lista antiga ou inexistente de solicitações pendentes.
      school.pendingIds ||= [];
      // Evita inserir o mesmo pedido mais de uma vez.
      if (!school.pendingIds.includes(user.id)) school.pendingIds.push(user.id);
      // Persiste o pedido e abre a página da escola para exibir seu estado.
      if (saveDB()) { notify("Solicitação enviada para aprovação.", "success"); setRoute(`/school/${school.id}`); }
      return false;
    }
    // Adiciona o usuário como membro, salva e abre a página da escola.
    // Registra o identificador do usuário na lista de membros.
    school.memberIds.push(user.id);
    // Interrompe o fluxo se a alteração não puder ser persistida.
    if (!saveDB()) return false;
    // Abre a página da escola depois que a associação foi salva.
    setRoute(`/school/${school.id}`);
    // Sinaliza que a entrada foi concluída sem aprovação pendente.
    return true;
  }
  // Localiza a conta autenticada usando o identificador salvo na sessão local.
  function currentUser() {
    // Lê o identificador gravado no login atual.
    const id = localStorage.getItem(SESSION_KEY);
    // Retorna a conta correspondente ou null quando nenhuma conta está conectada.
    return db.users.find(user => user.id === id) || null;
  }
  // Gera identificadores únicos para contas, escolas, publicações e demais registros.
  function id() { return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
  // Converte caracteres especiais em entidades HTML antes de inserir texto do usuário na página.
  function esc(value = "") {
    // Substitui cada caractere especial para que dados digitados sejam exibidos como texto seguro.
    return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }
  // Formata datas para português brasileiro; devolve texto vazio se a data for inválida.
  function dateLabel(value) {
    try { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
    // Evita quebrar a tela se o valor recebido não puder ser convertido em data.
    catch { return ""; }
  }
  // Mostra uma notificação temporária para confirmar ações ou avisar sobre erros.
  function notify(message, type = "") {
    const old = document.querySelector(".toast");
    // Remove qualquer notificação anterior para não empilhar mensagens na tela.
    if (old) old.remove();
    const toast = document.createElement("div");
    // Define as classes que controlam a aparência visual da notificação.
    toast.className = `toast notice ${type}`;
    // Insere a mensagem como texto para evitar interpretar conteúdo como HTML.
    toast.textContent = message;
    // Posiciona a notificação acima do conteúdo e limita sua largura em telas pequenas.
    toast.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:90;max-width:min(420px,calc(100vw - 36px));box-shadow:0 10px 40px #0008";
    document.body.append(toast);
    // Retira a notificação automaticamente após alguns segundos.
    setTimeout(() => toast.remove(), 4200);
  }
  // Navega para uma tela atualizando o fragmento da URL do site.
  function setRoute(route) { location.hash = route.startsWith("#") ? route : `#${route}`; }
  function routeAfterAuthentication(defaultRoute) {
    const token = sessionStorage.getItem(PENDING_INVITE_KEY);
    return token ? `/invite/${encodeURIComponent(token)}` : defaultRoute;
  }
  // Divide a rota atual em segmentos para selecionar página, escola e painel.
  function routeParts() { return (location.hash.slice(1) || "/schools").split("/").filter(Boolean); }
  // Monta o avatar do usuário com imagem ou inicial do nome.
  function avatar(user, size = "") {
    // Usa a foto existente ou a primeira letra do nome/usuário como alternativa.
    const content = user && user.avatar ? `<img src="${user.avatar}" alt="">` : esc((user?.name || user?.username || "?").trim().charAt(0).toUpperCase());
    // Devolve o elemento visual do avatar com a classe de tamanho solicitada.
    return `<span class="avatar ${size}">${content}</span>`;
  }
  // Retorna somente as iniciais para preservar a identificação no ranking.
  function rankingInitials(name) {
    return String(name || "?").trim().split(/\s+/).filter(Boolean).map(part => part.charAt(0).toUpperCase()).join("") || "?";
  }
  // Procura uma escola pelo identificador no banco local.
  // Retorna a escola correspondente ou undefined se o identificador não estiver cadastrado.
  function getSchool(schoolId) { return db.schools.find(school => school.id === schoolId); }
  // Verifica se a conta indicada possui permissão administrativa na escola.
  // Converte a validação de escola, usuário e lista administrativa em um booleano.
  function isChiefAdmin(user) { return Boolean(user && user.accountType === "chief-admin"); }
  function canAdmin(school, user = currentUser()) {
    return Boolean(school && user && (isChiefAdmin(user) || (school.adminIds || []).includes(user.id)));
  }
  function canCreateRooms(user = currentUser()) {
    return Boolean(user && (
      ["admin", "chief-admin"].includes(user.accountType) ||
      db.schools.some(school => canAdmin(school, user))
    ));
  }
  function hasAssignedAdminAccess(userId, schools = db.schools, users = db.users) {
    return (users || []).some(user => user.id === userId && isChiefAdmin(user)) ||
      (schools || []).some(school => (school.adminIds || []).includes(userId));
  }
  function hasAdminPasswordMark(password) { return String(password || "").toUpperCase().includes("UOU"); }
  // Verifica se a conta administra ao menos uma escola e pode gerenciar avisos.
  function canManageAnnouncements(user = currentUser()) { return Boolean(user && db.schools.some(school => canAdmin(school, user))); }
  // Verifica se a conta indicada pertence à escola.
  // Confere se a lista de membros contém o identificador da conta.
  function isMember(school, user = currentUser()) { return Boolean(school && user && school.memberIds.includes(user.id)); }
  // Obtém o nome de uma conta pelo identificador ou informa que ela foi removida.
  function memberName(userId) {
    // Procura a conta associada ao identificador recebido.
    const user = db.users.find(item => item.id === userId);
    // Exibe o nome salvo ou uma indicação para contas que não existem mais.
    return user ? user.name : "Conta removida";
  }
  // Exibe o aviso adequado ao armazenamento ativo.
  function authNotice() {
    // Retorna o aviso de protótipo local exibido em login, cadastro e ajuda.
    return `<div class="notice warning"><strong>Modo somente local.</strong> Os dados ficam apenas neste navegador. Não há banco remoto, autenticação real, sincronização ou armazenamento compartilhado. Não use dados pessoais ou senhas reais.</div>`;
  }
  // Desenha o conteúdo da tela atual e, quando aplicável, inclui navegação e rodapé.
  function shell(content, options = {}) {
    // Obtém a conta conectada para decidir quais partes comuns da página mostrar.
    const user = currentUser();
    // Oculta a barra para telas que pedem isso e para visitantes sem sessão.
    const showHeader = options.header !== false && user;
    // Substitui o conteúdo da aplicação pelo cabeçalho, tela e aviso de modo local.
    const footer = SHEETS_MODE
      ? `<p class="footer-note" data-sheets-status>${esc(sheetsSyncStatus)}</p>`
      : `<p class="footer-note">Modo somente local · dados disponíveis apenas neste navegador</p>`;
    root.innerHTML = `${showHeader ? header(user) : ""}${content}${showHeader ? footer : ""}`;
    // Para telas públicas sem usuário, mostra os links de entrar e cadastrar.
    if (!user && options.header !== false) root.insertAdjacentHTML("afterbegin", header(null));
  }
  // Gera a barra superior com navegação, busca, conta e botão de saída.
  function header(user) {
    // Define opções de navegação diferentes para usuário autenticado e visitante.
    const nav = user ? `
      <a href="#/schools" class="${routeParts()[0] === "schools" ? "active" : ""}"><span aria-hidden="true">🏆</span> Ranking</a>
      <a href="#/help" class="${routeParts()[0] === "help" ? "active" : ""}">Aviso</a>
      ${isChiefAdmin(user) || db.schools.some(school => canAdmin(school, user)) ? `<a href="#/admin" class="admin-link ${routeParts()[0] === "admin" ? "active" : ""}">Painel ADM</a>` : ""}
      <a href="#/profile" class="${routeParts()[0] === "profile" ? "active" : ""}">Perfil</a>
      ${user ? `<a class="account-link" href="#/profile">${avatar(user)}<span class="account-name">${esc(user.name)}</span></a>` : themeToggle()}
      <button type="button" data-action="logout" title="Sair">Sair</button>` : `${themeToggle()}<a href="#/login">Entrar</a><a href="#/register">Cadastrar</a>`;
    // Monta a barra visual e os controles de navegação adequados ao estado da conta.
    return `<header class="topbar">
      <a class="brand" href="${user ? "#/schools" : "#/login"}"><span class="brand-mark">U</span><span><span class="brand-name">UOURANKING</span><small>UOURANKING</small></span></a>
      ${user ? `<div class="search global-search"><label><span class="search-icon" aria-hidden="true">⌕</span><input aria-label="Pesquisar alunos" placeholder="Pesquisar alunos..." value="${esc(studentSearch)}" data-action="global-search" autocomplete="off"></label><div class="global-search-results" id="global-search-results">${studentSearchOpen ? globalStudentSearchResults(studentSearch) : ""}</div></div>` : ""}
      <nav class="nav" aria-label="Navegação principal">${nav}</nav>
      ${user ? themeToggle() : ""}
    </header>`;
  }
  function matchingStudents(query) {
    const term = String(query || "").trim().toLowerCase();
    if (!term) return [];
    return db.users.filter(student =>
      !["admin", "chief-admin"].includes(student.accountType) &&
      `${student.name || ""} ${student.username || ""}`.toLowerCase().includes(term)
    );
  }
  function studentSearchResult(student, option = false) {
    return `<button type="button" class="student-search-result"${option ? ` role="option"` : ""} data-action="student-search-result" data-id="${esc(student.id)}">${avatar(student)}<span><strong>${esc(student.name || student.username || "Aluno")}</strong><small>@${esc(student.username || "")}</small></span></button>`;
  }
  function globalStudentSearchResults(query) {
    const term = String(query || "").trim();
    if (!term) return "";
    if (term.length < 2) return `<p class="search-empty">Digite ao menos 2 caracteres.</p>`;
    const students = matchingStudents(term);
    if (!students.length) return `<p class="search-empty">Nenhum aluno encontrado.</p>`;
    return `<div role="listbox" aria-label="Alunos encontrados">${students.slice(0, 7).map(student => studentSearchResult(student, true)).join("")}</div>${students.length > 7 ? `<a class="student-search-more" href="#/students" data-action="student-search-more">Ver todos os ${students.length} resultados</a>` : ""}`;
  }
  function studentSearchPageView(query) {
    const term = String(query || "").trim();
    const students = matchingStudents(term);
    if (term.length < 2) {
      return { summary: "Localize alunos cadastrados no sistema.", content: `<section class="card empty"><strong>Pesquise pelo nome ou usuário de um aluno.</strong>Use a barra de pesquisa no topo.</section>` };
    }
    if (!students.length) {
      return { summary: `0 resultados para “${term}”`, content: `<section class="card empty"><strong>Nenhum aluno encontrado.</strong>Tente outro nome ou usuário.</section>` };
    }
    const content = `<div class="student-search-list">${students.slice(0, 50).map(student => studentSearchResult(student)).join("")}</div>${students.length > 50 ? `<p class="muted small">Exibindo os primeiros 50 de ${students.length} resultados. Refine a pesquisa para localizar outros alunos.</p>` : ""}`;
    return { summary: `${students.length} resultado${students.length === 1 ? "" : "s"} para “${term}”`, content };
  }
  function renderStudentSearchPage() {
    const view = studentSearchPageView(studentSearch);
    shell(`<main class="main narrow"><section class="page-heading"><div><h1>Buscar alunos</h1><p class="muted" id="student-search-summary">${esc(view.summary)}</p></div></section><div id="student-search-content">${view.content}</div></main>`);
  }
  // Exibe um controle acessível para alternar entre os temas claro e escuro.
  function themeToggle() {
    const nextTheme = currentTheme === "dark" ? "light" : "dark";
    const label = nextTheme === "light" ? "Claro" : "Escuro";
    return `<button type="button" class="theme-toggle" data-action="theme-toggle" aria-label="Mudar para tema ${label.toLowerCase()}" title="Mudar para tema ${label.toLowerCase()}"><span aria-hidden="true">${currentTheme === "dark" ? "☼" : "☾"}</span><span>${label}</span></button>`;
  }
  // Seleciona e renderiza a tela correspondente à rota atual.
  function render() {
    if (SHEETS_MODE && !sheetsReady) return;
    // Recarrega o banco para refletir alterações feitas no armazenamento local.
    db = loadDB();
    // Separa a rota em segmentos como nome da página, identificador e aba.
    const parts = routeParts();
    // Identifica a sessão para bloquear rotas privadas quando não há login.
    const user = currentUser();
    // Exige autenticação para qualquer rota diferente das telas de autenticação.
    if (!user && !["login", "register", "admin-key", "admin-login", "admin-register", "invite"].includes(parts[0])) return renderAuth("login");
    if (["login", "register"].includes(parts[0])) {
      adminGateOpen = false;
      adminGateKey = "";
      return renderAuth(parts[0]);
    }
    if (parts[0] === "admin-key") {
      adminGateOpen = false;
      adminGateKey = "";
      return renderAuth(parts[0]);
    }
    if (["admin-login", "admin-register"].includes(parts[0])) {
      if (!adminGateOpen) { setRoute("/admin-key"); return; }
      return renderAuth(parts[0]);
    }
    if (parts[0] === "invite") return renderInvite(parts[1] || "");
    // Direciona as demais rotas para suas respectivas páginas do site.
    if (parts[0] === "schools") {
      if (parts[1] === "code") return setRoute("/schools");
      return parts[1] === "new" ? renderSchoolCreate() : renderSchools();
    }
    if (parts[0] === "school") return renderSchool(parts[1], parts[2] || "ranking", parts[3] || "geral");
    if (parts[0] === "admin") return renderAdmin(parts[1], parts[2] || "overview", parts[3]);
    if (parts[0] === "students") return renderStudentSearchPage();
    if (parts[0] === "post") return renderSharedPost(parts[1]);
    if (parts[0] === "profile") return renderProfile();
    if (parts[0] === "help") return renderHelp();
    // Redireciona qualquer rota desconhecida para escolas.
    return setRoute("/schools");
  }

  function renderInvite(token) {
    if (token.length < 32 || token.length > 100) {
      return shell(`<main class="page narrow"><section class="card card-pad"><h1>Convite inválido</h1><p class="muted">Confira se o link foi copiado por completo.</p><a class="button secondary" href="#/login">Ir para o login</a></section></main>`, { header: false });
    }
    sessionStorage.setItem(PENDING_INVITE_KEY, token);
    const user = currentUser();
    if (!user) {
      return shell(`<main class="page narrow"><section class="card card-pad"><h1>Convite para uma sala</h1><p class="muted">Entre ou crie uma conta de aluno para solicitar acesso. O convite continuará disponível nesta aba.</p><div class="inline-actions"><a class="button" href="#/login">Entrar</a><a class="button secondary" href="#/register">Criar conta</a><button type="button" class="button secondary" data-action="invite-cancel">Cancelar</button></div></section></main>`, { header: false });
    }
    if (["admin", "chief-admin"].includes(user.accountType)) {
      return shell(`<main class="page narrow"><section class="card card-pad"><h1>Convite para uma sala</h1><p class="muted">Este convite é destinado a contas de alunos, não a administradores.</p><button type="button" class="button secondary" data-action="invite-cancel">Voltar às salas</button></section></main>`, { header: false });
    }
    return shell(`<main class="page narrow"><section class="card card-pad"><h1>Solicitar entrada na sala</h1><p class="muted">Sua solicitação será enviada aos administradores da sala. O convite é de uso único e expira em 24 horas.</p><form data-form="invite-request"><input type="hidden" name="token" value="${esc(token)}"><div class="inline-actions"><button class="button" type="submit">Solicitar aprovação</button><button type="button" class="button secondary" data-action="invite-cancel">Cancelar</button></div></form></section></main>`);
  }

  function requestLocalRoomInvite(token, user) {
    if (["admin", "chief-admin"].includes(user.accountType)) throw new Error("Este convite é destinado a contas de alunos.");
    const enteredValue = String(token || "").trim();
    const school = db.schools.find(item => (item.invites || []).some(invite => invite.token === enteredValue));
    const invite = school && school.invites.find(item => item.token === enteredValue);
    if (!school || !invite) throw new Error("Este link de convite é inválido.");
    if ((school.memberIds || []).includes(user.id)) return { status: "member", schoolId: school.id, schoolName: school.name };
    if ((school.pendingIds || []).includes(user.id)) return { status: "pending", schoolId: school.id, schoolName: school.name };
    if (invite.revokedAt) throw new Error("Este convite foi revogado.");
    const expiresAt = new Date(invite.expiresAt).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error("Este convite expirou.");
    if (invite.usedAt) throw new Error("Este convite já foi utilizado.");

    const previousPending = school.pendingIds || [];
    const previousUsedAt = invite.usedAt || "";
    const previousUsedBy = invite.usedBy || "";
    school.pendingIds = [...previousPending, user.id];
    invite.usedAt = new Date().toISOString();
    invite.usedBy = user.id;
    if (!saveDB()) {
      school.pendingIds = previousPending;
      invite.usedAt = previousUsedAt;
      invite.usedBy = previousUsedBy;
      throw new Error("Não foi possível registrar a solicitação.");
    }
    return { status: "pending", schoolId: school.id, schoolName: school.name };
  }

  function normalizeUsername(value) {
    return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  }
  // Desenha o formulário de entrada ou cadastro conforme o modo recebido.
  function renderAuth(mode) {
    const userRegister = mode === "register";
    const adminRegister = mode === "admin-register";
    const register = userRegister || adminRegister;
    const adminGate = mode === "admin-key";
    const adminLogin = mode === "admin-login";
    const adminMode = adminGate || adminLogin || adminRegister;
    const formKind = adminGate ? "admin-key" : adminLogin ? "admin-login" : adminRegister ? "admin-register" : userRegister ? "register" : "login";
    const title = adminGate ? "Acesso de administrador" : adminMode ? adminRegister ? "Criar conta administrativa" : "Login do administrador" : register ? "Criar conta" : "Boas-vindas";
    const subtitle = adminGate ? "Informe a palavra-chave para continuar." : adminRegister ? "Cadastre uma conta administrativa separada." : adminLogin ? "Entre com sua conta administrativa." : register ? "Crie seu perfil para começar." : "Entre para continuar para sua comunidade escolar.";
    const authTabs = `<nav class="auth-mode-tabs" aria-label="Tipo de acesso"><a class="${adminMode ? "" : "active"}" href="#/login">Usuário</a><a class="${adminMode ? "active" : ""}" href="#/admin-key">Administrador</a></nav>`;
    const identityFields = `<div class="field"><label for="name">Nome</label><input id="name" name="name" required maxlength="70" autocomplete="name"></div>
      <div class="field"><label for="username">Nome de usuário</label><input id="username" name="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]+( [A-Za-z0-9_]+)*" autocomplete="username"><small class="muted">Letras, números, _ e espaços entre palavras</small></div>
      <div class="field"><label for="email">E-mail</label><input id="email" name="email" type="email" required autocomplete="email"></div>`;
    const passwordField = `<div class="field"><div class="row between"><label for="password">Senha</label>${adminMode && !adminGate ? `<small class="muted">Obrigatório incluir “UOU”</small>` : ""}</div><input id="password" name="password" type="password" required minlength="8" autocomplete="${register ? "new-password" : "current-password"}"></div>`;
    // Monta o formulário adequado e oculta a barra de navegação nesta tela pública.
    shell(`<main class="auth-wrap"><section class="auth-card card">
      <div class="auth-brand-row"><a class="brand" href="#/login"><span class="brand-mark">U</span><span><span class="brand-name">UOURANKING</span><small>UOURANKING</small></span></a>${themeToggle()}</div>
      ${authTabs}<h1>${title}</h1>
      <p class="muted">${subtitle}</p>
      ${authNotice()}
      <form data-form="${formKind}" class="stack" style="gap:0;margin-top:18px">
        ${adminGate ? `<div class="field"><label for="access-key">Palavra-chave</label><input id="access-key" name="accessKey" type="password" required autocomplete="off"></div>` :
          register ? `${identityFields}${passwordField}<div class="field"><label for="confirm">Confirmar senha</label><input id="confirm" name="confirm" type="password" required minlength="8" autocomplete="new-password"></div>` :
          `<div class="field"><label for="login">E-mail ou nome de usuário</label><input id="login" name="login" required autocomplete="username"><small class="muted">Se o usuário tiver mais de uma palavra, mantenha os espaços.</small></div>${passwordField}`}
        <button class="button" type="submit">${adminGate ? "Continuar" : register ? "Cadastrar" : "Entrar"}</button>
      </form>
      <p class="muted small" style="margin:18px 0 0">${adminGate ? `Acesso de usuário? <a href="#/login">Voltar ao login</a>` :
        adminRegister ? `Já tem conta administrativa? <a href="#/admin-login">Entrar</a>` :
        adminLogin ? `Ainda não tem conta administrativa? <a href="#/admin-register">Cadastrar</a>` :
        userRegister ? `Já tem conta? <a href="#/login">Entrar</a>` : `Ainda não tem conta? <a href="#/register">Cadastrar</a>`}</p>
    </section></main>`, { header: false });
  }

  // Encaminha a senha e o salt ao serviço local de criação de hash.
  async function passwordDigest(password, salt) {
    // Aguarda o serviço de senha devolver o hash correspondente à senha e ao salt.
    return window.UOUPasswords.digest(password, salt);
  }
  // Valida e processa o cadastro de uma conta ou a autenticação de uma conta existente.
  async function handleAuth(form) {
    // Lê os campos preenchidos pelo usuário em um objeto chave/valor.
    const fields = Object.fromEntries(new FormData(form).entries());
    const kind = form.dataset.form;
    if (kind === "admin-key") {
      try {
        if (SHEETS_MODE) await runSheetsMethod("verifyAdminAccessKey", fields.accessKey);
        else if (fields.accessKey !== ADMIN_ACCESS_KEY) throw new Error("Palavra-chave incorreta.");
        adminGateOpen = true;
        adminGateKey = fields.accessKey;
        setRoute("/admin-login");
      } catch (error) { notify(error.message || "Não foi possível validar a palavra-chave.", "error"); }
      return;
    }
    const adminRegister = kind === "admin-register";
    const register = kind === "register" || adminRegister;
    const adminLogin = kind === "admin-login";
    if (adminRegister && !adminGateOpen) return setRoute("/admin-key");
    if (adminLogin && !adminGateOpen) return setRoute("/admin-key");
    if (register) {
      const username = normalizeUsername(fields.username);
      const email = fields.email.trim().toLowerCase();
      if (username.length < 3 || username.length > 24 || !/^[a-z0-9_]+(?: [a-z0-9_]+)*$/.test(username)) {
        return notify("O nome de usuário deve ter de 3 a 24 caracteres e usar letras, números, _ ou espaços entre palavras.", "error");
      }
      if (adminRegister && !hasAdminPasswordMark(fields.password)) return notify("A senha administrativa deve conter “UOU”.", "error");
      // Interrompe o cadastro e mostra erro se as duas senhas forem diferentes.
      if (fields.password !== fields.confirm) return notify("As senhas não conferem.", "error");
      // Impede criar outra conta com um e-mail ou nome de usuário já usado.
      if (!SHEETS_MODE && db.users.some(user => user.username === username || user.email === email)) return notify("Este usuário ou e-mail já está cadastrado neste navegador.", "error");
      // Gera um salt independente para proteger o hash da senha desta conta.
      const salt = id();
      try {
        // Gera hash da senha, cria a conta e persiste os dados sem armazenar a senha original.
        const passwordHash = await passwordDigest(fields.password, salt);
        // Cria o objeto da conta com perfil, permissões e listas iniciais vazias.
        const chiefAvailable = !db.users.some(item => item.accountType === "chief-admin");
        const isChiefCandidate = adminRegister && chiefAvailable && fields.name.trim().toUpperCase() === "JOHN";
        const user = { id: id(), name: isChiefCandidate ? "JOHN" : fields.name.trim(), username, email, salt, passwordHash, avatar: "", bio: "", adminIds: [], accountType: isChiefCandidate ? "chief-admin" : adminRegister ? "admin" : "user", savedPostIds: [], hideRankingIdentity: false, createdAt: new Date().toISOString() };
        if (SHEETS_MODE) {
          if (adminRegister) {
            const registration = await runSheetsMethod("registerAdminAccount", user, adminGateKey);
            notify(registration.accountType === "chief-admin"
              ? "Conta JOHN criada como administrador chefe com acesso global."
              : "Conta administrativa criada. Peça a um administrador de sala para atribuir acesso.", "success");
            setRoute("/admin-login");
            render();
            return;
          }
          const authentication = await runSheetsMethod("registerAccount", user);
          setSheetsSession(authentication);
          setRoute(routeAfterAuthentication("/schools"));
          render();
          return;
        }
        // Adiciona a conta recém-criada ao banco em memória.
        db.users.push(user);
        // Se a gravação falhar, remove a conta da memória e encerra o cadastro.
        if (!saveDB()) { db.users = db.users.filter(item => item.id !== user.id); return; }
        if (adminRegister) {
          notify(isChiefAdmin(user)
            ? "Conta JOHN criada como administrador chefe com acesso global."
            : "Conta administrativa criada. Ela só poderá administrar salas que criar.", "success");
          localStorage.setItem(SESSION_KEY, user.id);
          adminGateOpen = false;
          adminGateKey = "";
          setRoute("/admin");
          render();
          return;
        }
        // Inicia a sessão local da nova conta.
        localStorage.setItem(SESSION_KEY, user.id);
        // Abre a página de escolas após o cadastro.
        setRoute(routeAfterAuthentication("/schools"));
        render();
      } catch (error) { notify(error.message || "Não foi possível criar a conta.", "error"); }
      return;
    }
    if (adminLogin && !hasAdminPasswordMark(fields.password)) return notify("A senha administrativa deve conter “UOU”.", "error");
    // No login, procura a conta por e-mail ou nome de usuário.
    // Normaliza o identificador informado para fazer a busca sem diferenciar maiúsculas.
    const login = normalizeUsername(fields.login);
    if (SHEETS_MODE) {
      try {
        const salt = await runSheetsMethod("getLoginSalt", login);
        const passwordHash = await passwordDigest(fields.password, salt);
        const authentication = await runSheetsMethod(adminLogin ? "loginAdminAccount" : "loginAccount", login, passwordHash);
        const authenticatedUser = authentication.user;
        const hasAdminRole = ["admin", "chief-admin"].includes(authenticatedUser.accountType);
        const hasAssignedSchool = hasAssignedAdminAccess(authenticatedUser.id, authentication.database?.schools, authentication.database?.users);
        if (adminLogin && !hasAdminRole) return notify("Esta conta não é administrativa. Crie uma conta pela aba Administrador.", "error");
        if (adminLogin && !hasAssignedSchool) return notify("Um administrador de sala precisa atribuir acesso à sua conta.", "error");
        if (!adminLogin && hasAdminRole) return notify("Entre pela aba Administrador.", "error");
        setSheetsSession(authentication);
        setRoute(adminLogin ? "/admin" : routeAfterAuthentication("/schools"));
        render();
      } catch (error) {
        notify(error.message || "Não foi possível entrar.", "error");
      }
      return;
    }
    // Procura a conta usando o e-mail ou o nome de usuário digitado.
    const user = db.users.find(item => item.email === login || item.username === login);
    // Avisa e interrompe quando não há conta correspondente neste navegador.
    if (!user) return notify("Conta não encontrada neste navegador.", "error");
    try {
      // Compara o hash informado com o hash guardado antes de iniciar a sessão local.
      if (await passwordDigest(fields.password, user.salt) !== user.passwordHash) return notify("Senha incorreta.", "error");
      const hasAdminRole = ["admin", "chief-admin"].includes(user.accountType);
      if (adminLogin && !hasAdminRole) return notify("Esta conta não é administrativa. Crie uma conta pela aba Administrador.", "error");
      if (!adminLogin && hasAdminRole) return notify("Entre pela aba Administrador.", "error");
      // Marca a conta encontrada como sessão ativa neste navegador.
      localStorage.setItem(SESSION_KEY, user.id);
      // Redireciona à página de escolas e renderiza a sessão autenticada.
      setRoute(adminLogin ? "/admin" : routeAfterAuthentication("/schools"));
      render();
    } catch (error) { notify(error.message || "Não foi possível entrar.", "error"); }
  }

  // Constrói um cartão do feed com autor, mídia, curtidas, comentários e ações disponíveis.
  function postCard(post) {
    // Obtém a conta conectada, usada para marcar ações próprias e salvas.
    const user = currentUser();
    // Busca informações do autor e da escola para preencher o cabeçalho da publicação.
    const author = db.users.find(item => item.id === post.userId);
    const school = post.schoolId ? getSchool(post.schoolId) : null;
    // Prepara comentários e identifica se a conta atual curtiu ou salvou a publicação.
    const comments = post.comments || [];
    const liked = (post.likes || []).includes(user.id);
    const saved = (user.savedPostIds || []).includes(post.id);
    // Escolhe como exibir um anexo: imagem, vídeo ou link para baixar outro tipo de arquivo.
    const media = post.attachment ? post.attachment.type.startsWith("image/") ? `<img class="post-media" src="${post.attachment.data}" alt="${esc(post.attachment.name)}">` :
      post.attachment.type.startsWith("video/") ? `<video class="post-media" controls src="${post.attachment.data}"></video>` :
        `<a class="pill" href="${post.attachment.data}" download="${esc(post.attachment.name)}">📎 ${esc(post.attachment.name)}</a>` : "";
    // Gera o cartão com dados escapados, controles de interação e comentários quando abertos.
    return `<article class="card post" data-post="${post.id}">
      <div class="post-header">${avatar(author)}<div class="post-meta"><strong>${esc(author?.name || "Conta removida")}</strong><div class="muted small">${school ? `<a href="#/school/${school.id}">${esc(school.name)}</a> · ` : ""}${dateLabel(post.createdAt)}</div></div>
      ${post.userId === user.id ? `<button class="icon-button" aria-label="Opções da publicação" data-action="post-menu" data-id="${post.id}">⋯</button>` : `<button class="icon-button" aria-label="Denunciar publicação" data-action="report" data-id="${post.id}">⚑</button>`}</div>
      ${post.text ? `<div class="post-body">${esc(post.text)}</div>` : ""}${media}
      <div class="post-actions"><button class="${liked ? "is-active" : ""}" data-action="like" data-id="${post.id}">♥ ${post.likes?.length || 0}</button>
        <button data-action="comments" data-id="${post.id}">◯ ${comments.length} comentários</button>
        <button class="${saved ? "is-active" : ""}" data-action="save" data-id="${post.id}">${saved ? "★ Salvo" : "☆ Salvar"}</button>
        <button data-action="share" data-id="${post.id}">↗ Compartilhar</button></div>
      ${post.showComments ? `<div class="comments">${comments.length ? comments.map(comment => `<div class="comment"><div class="row between"><strong>${esc(memberName(comment.userId))}</strong>${comment.userId === user.id ? `<button class="button ghost small" data-action="comment-delete" data-id="${post.id}" data-comment="${comment.id}">Excluir</button>` : ""}</div><div style="margin-top:5px">${esc(comment.text)}</div></div>`).join("") : `<span class="muted small">Ainda não há comentários.</span>`}
        <form class="row" data-form="comment" data-id="${post.id}"><input class="input" name="text" required maxlength="500" placeholder="Escreva um comentário..." aria-label="Escreva um comentário"><button class="button secondary" type="submit">Enviar</button></form></div>` : ""}
    </article>`;
  }

  // Desenha a lista de escolas e aplica o filtro de pesquisa digitado no site.
  function renderSchools() {
    // Normaliza o termo para permitir buscas sem diferença entre maiúsculas e minúsculas.
    const query = schoolSearch.trim().toLowerCase();
    // Filtra salas pelo nome do curso, número ou descrição.
    const schools = db.schools.filter(school => !query || `${school.name} ${school.institution} ${school.description}`.toLowerCase().includes(query));
    // Renderiza cartões com dados das escolas ou a mensagem apropriada para lista vazia.
    shell(`<main class="main schools-page">
      <section class="schools-hero card"><div class="schools-hero-icon" aria-hidden="true">⌂</div><div class="schools-hero-copy"><h1>RANK</h1><p>Encontre sua nota de dominio</p></div>${canCreateRooms() ? `<a class="button" href="#/schools/new">＋ Criar Turma Nova</a>` : ""}</section>
      <label class="schools-search"><span aria-hidden="true">⌕</span><input id="school-search" aria-label="Pesquisar pelo nome do curso" value="${esc(schoolSearch)}" placeholder="Pesquisar por curso..." data-action="school-search"></label>
      ${schools.length ? `<div class="school-grid">${schools.map(school => `<article class="card school-card"><div class="cover">${school.cover ? `<img src="${school.cover}" alt="" style="width:100%;height:130px;object-fit:cover">` : "⌂"}</div><div class="body"><h3>${esc(school.name)}</h3><p class="muted small">Número de Sala: ${esc(school.institution || "Não informado")}</p>${school.description ? `<p class="small">${esc(school.description)}</p>` : ""}<div class="row between"><span class="pill">${school.memberIds.length} ${school.memberIds.length === 1 ? "membro" : "membros"} · ${school.isPrivate === false ? "Aberta" : "Privada"}</span>${isMember(school) ? `<a class="button secondary" href="#/school/${school.id}">Abrir →</a>` : `<button class="button" data-action="school-join" data-id="${school.id}">Entrar →</button>`}</div></div></article>`).join("")}</div>` : `<section class="card empty schools-empty"><span class="empty-icon" aria-hidden="true">⌂</span><strong>${query ? "Nenhuma escola encontrada." : "Ainda não há escolas cadastradas."}</strong>${query ? "Tente outro termo de pesquisa." : "Sua escola poderá aparecer aqui após ser cadastrada."}</section>`}
    </main>`);
  }
  // Exibe o formulário para cadastrar uma escola e configurar acesso, descrição e imagem.
  function renderSchoolCreate() {
    if (!canCreateRooms()) {
      shell(`<main class="main narrow"><section class="card empty"><strong>Apenas administradores podem criar salas.</strong><p><a class="button secondary" href="#/schools">Voltar para Ranking</a></p></section></main>`);
      return;
    }
    // Exibe os campos de cadastro da turma sem exigir senha de acesso.
    shell(`<main class="main narrow"><div class="page-heading"><div><a class="muted small" href="#/schools">← Voltar para Ranking</a><h1 style="margin-top:10px">Criar Turma</h1><p class="muted">Configure os dados da sua turma.</p></div></div>${authNotice()}
      <form class="card card-pad" data-form="school-create" style="margin-top:18px">
        <div class="form-grid">
          <div class="field span-2"><label for="school-name">Nome do Curso *</label><input id="school-name" name="name" required maxlength="100"></div>
          <div class="field"><label for="institution">Número de Sala</label><input id="institution" name="institution" maxlength="100"></div>
          <div class="field"><label for="creator-name">Nome de quem está criando</label><input id="creator-name" name="creatorName" maxlength="70" value="${esc(currentUser().name)}"></div>
          <div class="field"><label for="room-type">Tipo de sala *</label><select id="room-type" name="roomType" required><option value="Sala de Estudos" selected>Sala de Estudos</option></select></div>
          <div class="field span-2"><label for="description">Descrição (opcional)</label><textarea id="description" name="description" maxlength="600"></textarea></div>
        </div><button class="button" type="submit">Criar Turma</button>
      </form></main>`);
  }

  // Controla o acesso à escola, exibindo estado de aprovação ou solicitando a senha.
  function schoolAccess(school, tab) {
    // Usa a conta autenticada para conferir aprovação e associação à escola.
    const user = currentUser();
    // Mostra uma mensagem enquanto o pedido de entrada ainda aguarda decisão administrativa.
    if (school.pendingIds?.includes(user.id)) {
      shell(`<main class="main narrow"><section class="card empty"><strong>Solicitação aguardando aprovação.</strong>O administrador da escola precisa aprovar sua entrada.</section></main>`);
      return true;
    }
    // Se a escola for aberta, tenta adicionar a pessoa; se for privada, apresenta o formulário de senha.
    if (!isMember(school, user)) {
      if (school.isPrivate === false) {
        if (joinSchool(school)) return false;
        shell(`<main class="main narrow"><section class="card empty"><strong>Solicitação aguardando aprovação.</strong>O administrador da escola precisa aprovar sua entrada.</section></main>`);
        return true;
      }
      shell(`<main class="main narrow"><section class="card card-pad"><h1>Acesso à escola</h1><p class="muted">${esc(school.name)}</p><p>Esta comunidade exige uma senha definida por seu administrador.</p><form data-form="school-enter" data-id="${school.id}"><div class="field"><label for="entry-password">Senha de acesso</label><input id="entry-password" name="password" type="password" required></div><div class="inline-actions"><button class="button" type="submit">Entrar na escola</button><a class="button secondary" href="#/schools">Cancelar</a></div></form></section></main>`);
      return true;
    }
    // Retorna false para permitir que a página da escola seja renderizada.
    return false;
  }
  // Desenha uma página de escola e suas abas de ranking, arquivos, eventos e sobre.
  function renderSchool(schoolId, tab, rankingView = "geral") {
    // Busca os dados usados para renderizar a escola selecionada.
    const school = getSchool(schoolId);
    // Envia para a lista caso o identificador da escola não exista.
    if (!school) return setRoute("/schools");
    // Interrompe a renderização se for necessário solicitar entrada ou aguardar aprovação.
    if (schoolAccess(school, tab)) return;
    // Impede a visualização da área da escola por contas que não são membros nem administradores.
    if (!isMember(school) && !canAdmin(school)) return setRoute("/schools");
    // Define as abas disponíveis e corrige nomes de aba inválidos para o ranking.
    const tabs = ["ranking", "about"];
    if (!tabs.includes(tab)) tab = "ranking";
    // Seleciona a seção solicitada e aplica a privacidade configurada para o ranking.
    const contents = tab === "ranking" && school.ranking?.visibility === "admin" && !canAdmin(school) ?
      `<div class="card empty"><strong>Ranking privado.</strong>Somente administradores podem visualizar a classificação desta escola.</div>` :
      tab === "ranking" ? (rankingView === "top3" ? renderRanking(school, "geral", "top3") : renderRanking(school, rankingView)) : renderSchoolAbout(school);
    // Exibe a capa, identificação, navegação e conteúdo da aba escolhida.
    shell(`<main class="main">
      <section class="school-banner card"><div class="school-cover">${school.cover ? `<img src="${school.cover}" alt="">` : ""}<div><span class="pill">${esc(school.roomType)}</span><h1 style="margin:10px 0 4px">${esc(school.name)}</h1><p style="margin:0">${esc(school.description || "Comunidade escolar")}</p><p class="small muted" style="margin:9px 0 0">${school.memberIds.length} ${school.memberIds.length === 1 ? "membro" : "membros"} · Número de Sala: ${esc(school.institution || "Não informado")}</p></div></div></section>
      <nav class="school-tabs" aria-label="Navegação da escola">${tabs.map(key => `<a class="${tab === key ? "active" : ""}" href="#/school/${school.id}/${key}">${({ ranking: "Ranking", about: "Sobre" })[key]}</a>`).join("")}</nav>
      ${contents}</main>`);
  }
  // Solicita ao serviço de ranking a classificação calculada para a escola.
  function rankRows(school) {
    return window.UOURanking.calculate(Object.assign({}, school, { ranking: rankingConfigFor(school) }), db.users);
  }
  function rankingConfigFor(school) {
    const current = school.ranking || {};
    if (Array.isArray(current.areas) && current.areas.length) return current;
    const ranking = defaultRanking();
    ranking.scaleMax = Number(current.scaleMax) || 10;
    ranking.visibility = current.visibility || "members";
    const legacySubjects = (current.evaluations || []).map(evaluation => ({
      id: evaluation.id,
      name: evaluation.name,
      max: Number(evaluation.max) || 10
    }));
    if (legacySubjects.length) {
      ranking.areas.find(area => area.id === "base-tecnica").subjects.push(...legacySubjects);
    }
    return ranking;
  }
  function rankPlace(row, hidden = false) {
    if (hidden) return `<span class="muted">Oculta</span>`;
    const medals = { 1: ["🥇", "Ouro"], 2: ["🥈", "Prata"], 3: ["🥉", "Bronze"] };
    const medal = medals[row.position];
    const badgeClass = row.position <= 3 ? ` rank-${row.position}` : "";
    return `${medal ? `<span class="rank-medal" role="img" aria-label="Medalha de ${medal[1]}">${medal[0]}</span>` : ""}<span class="rank-badge${badgeClass}">${row.position}</span>`;
  }
  function renderRankingTable(rows, maxScore, scoreLabel) {
    const scoredRows = rows.filter(row => row.score !== null);
    if (!scoredRows.length) return `<div class="card empty"><strong>Nenhuma nota registrada.</strong>O ranking será exibido quando os administradores lançarem as notas.</div>`;
    return `<div class="card table-wrap ranking-table"><table><thead><tr><th>Colocação</th><th>Estudante</th><th>${esc(scoreLabel)}</th></tr></thead><tbody>${scoredRows.map((row, index) => {
      const hidden = index >= 3 && row.user.hideRankingIdentity === true;
      const member = hidden
        ? `<div class="ranking-member"><span class="avatar" aria-hidden="true">?</span><strong>Identidade oculta</strong></div>`
        : `<div class="ranking-member">${avatar(row.user)}<strong>${esc(rankingInitials(row.user.name))}</strong></div>`;
      const score = index < 3
        ? `<strong>${row.score.toFixed(2)}</strong><span class="muted"> / ${Number(maxScore)}</span>`
        : `<span class="muted">—</span>`;
      return `<tr><td>${rankPlace(row, hidden)}</td><td>${member}</td><td>${score}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }
  function renderUserGradeDetails(school, subjects) {
    const user = currentUser();
    if (!user || !subjects.length) return "";
    const rows = subjects.map(subject => {
      const periods = ["p1", "p2", "p3", "p4"].map((period, index) => school.periodGrades?.[user.id]?.[subject.id]?.[period] ?? (index === 0 ? school.grades?.[user.id]?.[subject.id] : undefined));
      const recoveries = ["p1", "p2", "p3", "p4"].map((period, index) => {
        const recovery = school.recoveryGrades?.[user.id]?.[subject.id];
        return recovery && typeof recovery === "object" ? recovery[period] : index === 0 ? recovery : undefined;
      });
      const effective = periods.map((period, index) => Number.isFinite(period) && Number.isFinite(recoveries[index]) ? Math.max(period, recoveries[index]) : Number.isFinite(period) ? period : recoveries[index]).filter(Number.isFinite);
      const directAverage = periods.filter(Number.isFinite);
      const finalScore = effective.length ? effective.reduce((total, value) => total + value, 0) / effective.length : null;
      return `<tr><td>${esc(subject.name)}</td>${periods.map(value => `<td>${Number.isFinite(value) ? value.toFixed(2) : "—"}</td>`).join("")}${recoveries.map(value => `<td>${Number.isFinite(value) ? value.toFixed(2) : "—"}</td>`).join("") }<td>${directAverage.length ? (directAverage.reduce((total, value) => total + value, 0) / directAverage.length).toFixed(2) : "—"}</td><td><strong>${finalScore === null ? "—" : finalScore.toFixed(2)}</strong></td></tr>`;
    }).join("");
    return `<section class="card card-pad user-grade-details"><h3>Suas notas por período</h3><p class="muted small">Visualização pessoal das notas lançadas. A recuperação é aplicada ao respectivo período para calcular a nota final.</p><div class="table-wrap"><table><thead><tr><th>Matéria</th><th>1º período</th><th>2º período</th><th>3º período</th><th>4º período</th><th>Rec. 1</th><th>Rec. 2</th><th>Rec. 3</th><th>Rec. 4</th><th>Média direta</th><th>Nota final</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  function renderRanking(school, selectedAreaId, rankingView = "full") {
    const ranking = rankingConfigFor(school);
    const topThreeOnly = rankingView === "top3";
    const selectedArea = ranking.areas.find(area => area.id === selectedAreaId);
    const activeAreaId = selectedArea ? selectedArea.id : "geral";
    const areaTabs = `<nav class="school-tabs ranking-area-tabs" aria-label="Divisões do ranking">
      <a class="${activeAreaId === "geral" && !topThreeOnly ? "active" : ""}" href="#/school/${school.id}/ranking/geral">Ranking completo</a>
      <a class="${topThreeOnly ? "active" : ""}" href="#/school/${school.id}/ranking/top3">Top 3</a>
      ${ranking.areas.map(area => `<a class="${activeAreaId === area.id ? "active" : ""}" href="#/school/${school.id}/ranking/${encodeURIComponent(area.id)}">${esc(area.name)}</a>`).join("")}
    </nav>`;
    const generalRows = rankRows(school).filter(row => row.score !== null);
    const visibleGeneralRows = topThreeOnly ? generalRows.slice(0, 3) : generalRows;
    const mine = generalRows.find(row => row.user.id === currentUser().id);
    const mineIndex = generalRows.findIndex(row => row.user.id === currentUser().id);
    const content = activeAreaId === "geral"
      ? `<section class="stack"><div class="ranking-title"><div><h2>${topThreeOnly ? "Top 3" : "Nota geral"}</h2><p class="muted small">${topThreeOnly ? "Os três primeiros alunos da classificação geral." : `Média das notas normalizadas das disciplinas · escala de 0 a ${Number(ranking.scaleMax || 10)}. As notas detalhadas aparecem apenas para os três primeiros.`}</p></div><span class="pill">${visibleGeneralRows.length} ${visibleGeneralRows.length === 1 ? "participante" : "participantes"}</span></div>${renderRankingTable(visibleGeneralRows, ranking.scaleMax || 10, "Nota geral")}</section>`
      : `<section class="stack"><div class="ranking-title"><div><h2>${esc(selectedArea.name)}</h2><p class="muted small">Classificação por disciplina. As notas aparecem apenas para os três primeiros.</p></div></div>
          ${selectedArea.subjects.length ? selectedArea.subjects.map(subject => {
            const subjectRows = window.UOURanking.calculateSubject(Object.assign({}, school, { ranking }), db.users, subject);
            return `<section class="stack"><div class="row between"><h3>${esc(subject.name)}</h3><span class="pill">Nota máxima: ${Number(subject.max)}</span></div>${renderRankingTable(subjectRows, subject.max, "Nota")}</section>`;
          }).join("") : `<div class="card empty"><strong>Esta área ainda não tem disciplinas.</strong>Um administrador pode adicioná-las no painel de ranking.</div>`}
        </section>`;
    return `<section class="ranking-page">${areaTabs}<section class="ranking-layout"><div class="ranking-main">${content}</div><aside class="ranking-aside stack">
      <section class="card card-pad personal-rank"><span class="muted small">Sua posição geral</span>${mine ? `<div class="personal-rank-user">${avatar(mine.user)}<div><strong>${mine.position}º lugar</strong><span>${mineIndex < 3 ? "Sua nota geral" : "Sua nota não aparece na lista"}</span></div></div>${mineIndex < 3 ? `<strong class="personal-score">${mine.score.toFixed(2)}</strong>` : ""}` : `<div class="empty small">Sua posição aparecerá após o registro das avaliações.</div>`}</section>
      <section class="card card-pad"><h3>Privacidade do ranking</h3><p class="muted small">A partir do quarto lugar, você pode ocultar seu nome e sua colocação nas configurações do perfil.</p><a class="text-link" href="#/profile">Abrir perfil →</a></section>
    </aside></section></section>`;
  }
  // Lista materiais da escola com categoria, autor e opção para baixar.
  function renderSchoolFiles(school) {
    // Usa a lista salva ou uma lista vazia em escolas sem arquivos cadastrados.
    const files = school.files || [];
    // Cria os links de download ou uma mensagem quando ainda não há materiais.
    return `<section class="stack"><div><h2>Arquivos</h2><p class="muted small">Materiais disponibilizados pela comunidade.</p></div>${files.length ? `<div class="stack">${files.map(file => `<article class="card card-pad row between"><div><strong>${esc(file.name)}</strong><div class="muted small">${esc(file.category || "Geral")} · enviado por ${esc(memberName(file.userId))}</div></div><a class="button secondary" href="${file.data}" download="${esc(file.name)}">Baixar</a></article>`).join("")}</div>` : `<div class="card empty"><strong>Nenhum arquivo disponível.</strong>Os materiais compartilhados aparecerão aqui.</div>`}</section>`;
  }
  // Exibe eventos ainda não realizados, ordenados pela data.
  function renderSchoolEvents(school) {
    // Filtra eventos a partir de hoje e ordena os próximos pela data.
    const events = (school.events || []).filter(event => new Date(event.date) >= new Date(new Date().toDateString())).sort((a, b) => a.date.localeCompare(b.date));
    // Exibe cartões com informações dos eventos ou aviso quando não existem eventos futuros.
    return `<section class="stack"><div><h2>Eventos</h2><p class="muted small">Próximas atividades desta escola.</p></div>${events.length ? `<div class="stack">${events.map(event => `<article class="card card-pad"><div class="row between"><h3>${esc(event.title)}</h3>${event.time ? `<span class="pill">${esc(event.time)}</span>` : ""}</div><p class="muted small">${new Date(`${event.date}T00:00:00`).toLocaleDateString("pt-BR")}${event.location ? ` · ${esc(event.location)}` : ""}</p><p>${esc(event.description || "")}</p></article>`).join("")}</div>` : `<div class="card empty"><strong>Nenhum evento cadastrado.</strong>Quando a escola criar eventos, eles aparecerão aqui.</div>`}</section>`;
  }
  // Mostra descrição, instituição, tipo de sala e quantidade de membros da escola.
  function renderSchoolAbout(school) {
    // Monta a seção Sobre usando os dados cadastrados e textos alternativos quando faltam.
    return `<section class="card card-pad"><h2>Sobre a comunidade</h2><p>${esc(school.description || "Esta comunidade ainda não adicionou uma descrição.")}</p><div class="stack"><div><span class="muted small">Número de Sala</span><div>${esc(school.institution || "Não informado")}</div></div><div><span class="muted small">Tipo de sala</span><div>${esc(school.roomType)}</div></div><div><span class="muted small">Membros</span><div>${school.memberIds.length}</div></div></div></section>`;
  }
  // Abre uma publicação compartilhada e exige participação na escola quando necessário.
  function renderSharedPost(postId) {
    // Busca a publicação que será aberta pela rota de compartilhamento.
    const post = db.posts.find(item => item.id === postId);
    // Retorna às escolas se a publicação não estiver mais cadastrada.
    if (!post) return setRoute("/schools");
    // Envia para a escola se a publicação for restrita a seus membros.
    if (post.schoolId && !isMember(getSchool(post.schoolId))) return setRoute(`/school/${post.schoolId}`);
    // Expande os comentários antes de exibir o cartão compartilhado.
    post.showComments = true;
    // Renderiza apenas a publicação compartilhada e o link de retorno às escolas.
    shell(`<main class="main narrow"><div class="page-heading"><div><a class="muted small" href="#/schools">← Voltar às escolas</a><h1 style="margin-top:10px">Publicação compartilhada</h1></div></div>${postCard(post)}</main>`);
  }

  // Monta o painel administrativo da escola e seleciona a seção solicitada.
  function renderAdmin(schoolId, panel, selectedSubjectId) {
    // Recupera a conta atual para verificar permissões de administração.
    const user = currentUser();
    // Limita a lista de escolas às administradas pela conta autenticada.
    const schools = db.schools.filter(school => canAdmin(school, user));
    // Exibe aviso e encerra a renderização quando não há acesso administrativo.
    if (!schools.length) {
      const emptyState = isChiefAdmin(user)
        ? `<strong>Nenhuma sala cadastrada.</strong>Crie a primeira sala pela seção Ranking para começar a administrar o sistema.`
        : user?.accountType === "admin"
          ? `<strong>Nenhuma sala administrada ainda.</strong>Esta conta só pode administrar salas que criar. Use Ranking para criar sua própria sala.`
        : `<strong>Sem acesso administrativo.</strong>O painel só aparece para administradores das escolas que você criou ou administra.`;
      shell(`<main class="main narrow"><section class="card empty">${emptyState}<p><a class="button secondary" href="#/schools">Ir para Ranking</a></p></section></main>`);
      return;
    }
    // Seleciona a escola da rota ou a primeira escola administrada.
    const school = schoolId ? getSchool(schoolId) : schools[0];
    // Redireciona para uma escola autorizada se a selecionada não existir ou não pertencer ao usuário.
    if (!school || !canAdmin(school, user)) return setRoute(`/admin/${schools[0].id}/overview`);
    // Lista as áreas válidas do painel e volta à visão geral para uma rota desconhecida.
    const panels = ["overview", "ranking-subjects", "ranking-grades", "member-management", "members", "about"];
    if (panel === "ranking") panel = "ranking-subjects";
    // Substitui por "overview" qualquer nome de painel que não seja reconhecido.
    if (!panels.includes(panel)) panel = "overview";
    // Relaciona as chaves internas de cada painel com o rótulo que aparece na navegação.
    const panelLabels = { overview: "Visão geral", "ranking-subjects": "Componentes Curriculares", "ranking-grades": "Gerenciar notas", "member-management": "Gerenciar membros", members: "Acessos", about: "Editar sobre" };
    // Cria os links das seções administrativas com destaque para a seção atual.
    const links = panels.map(key => `<a class="${key === panel ? "active" : ""}" href="#/admin/${school.id}/${key}">${panelLabels[key]}</a>`).join("");
    let content = "";
    // Na visão geral, cria atalhos para as ferramentas administrativas da escola.
    if (panel === "overview") {
      // Define as áreas, ícones e descrições dos atalhos da tela inicial administrativa.
      const tools = [
        ["ranking-subjects", "♛", "Componentes Curriculares", "Organize áreas, disciplinas e notas máximas."],
        ["ranking-grades", "▤", "Gerenciar notas", "Escolha uma matéria e lance as notas dos alunos."],
        ["member-management", "♙", "Gerenciar membros", "Edite perfis e preferências ou retire membros da sala."],
        ["members", "♙", "Acessos", "Atribua administradores e analise solicitações."],
        ["about", "ⓘ", "Editar Sobre", "Atualize informações da escola."]
      ];
      // Mostra contadores da escola e cartões que abrem cada ferramenta do painel.
      content = `<div class="admin-summary"><span class="pill">${school.memberIds.length} membros</span><span class="pill">${school.events.length} eventos</span><span class="pill">${school.files.length} arquivos</span></div><div class="admin-grid">${tools.map(([key, icon, title, description]) => `<a href="#/admin/${school.id}/${key}" data-admin-topic="${key}"><span class="admin-icon" aria-hidden="true">${icon}</span><strong>${title}</strong><span>${description}</span></a>`).join("")}</div>`;
    }
    // Renderiza o conteúdo específico da área administrativa escolhida.
    // Chama a função de interface vinculada à seção atual do painel.
    if (panel === "ranking" || panel === "ranking-subjects") content = renderAdminSubjects(school, selectedSubjectId);
    if (panel === "ranking-grades") content = renderAdminGrades(school, selectedSubjectId);
    if (panel === "member-management") content = renderAdminMemberManagement(school);
    if (panel === "members") content = renderAdminMembers(school);
    if (panel === "events") content = renderAdminEvents(school);
    if (panel === "files") content = renderAdminFiles(school);
    if (panel === "about") content = renderAdminAbout(school);
    if (panel === "settings") content = renderAdminSettings(school);
    if (panel === "security") content = renderAdminSecurity(school);
    // Monta o cabeçalho com seletor de escola, navegação e conteúdo administrativo escolhido.
    shell(`<main class="main admin-main"><div class="page-heading admin-page-heading"><div class="row"><span class="admin-crown" aria-hidden="true">♛</span><div><h1>Painel Administrativo</h1><p class="muted">${esc(school.name)} · gerencie sua sala e personalize a escola</p></div></div><select class="input" style="max-width:280px" data-action="admin-school" aria-label="Selecionar escola administrada">${schools.map(item => `<option value="${item.id}" ${item.id === school.id ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></div>${panel === "overview" ? "" : `<nav class="subnav">${links}</nav>`}<section class="stack">${content}</section></main>`);
  }
  // Renderiza as categorias editáveis e as tabelas de notas por disciplina.
  function renderAdminSubjects(school, selectedSubjectId) {
    const ranking = rankingConfigFor(school);
    const subjects = ranking.areas.flatMap(area => area.subjects.map(subject => ({ ...subject, areaId: area.id, areaName: area.name })));
    const selected = subjects.find(subject => subject.id === selectedSubjectId) || subjects[0];
    const subjectCount = subjects.length;
    const subjectOptions = subjects.map(subject => `<option value="${esc(subject.id)}" ${selected?.id === subject.id ? "selected" : ""}>${esc(subject.areaName)} · ${esc(subject.name)}</option>`).join("");
    const selectedForm = selected ? `<form data-form="subject-config" data-id="${school.id}" data-area="${esc(selected.areaId)}" data-subject="${esc(selected.id)}" class="card card-pad">
      <div class="ranking-config-heading"><div><h2>Editar matéria selecionada</h2><p class="muted small">${esc(selected.areaName)}</p></div><span class="pill">Nota máxima: ${Number(selected.max)}</span></div>
      <div class="form-grid" style="margin-top:16px"><div class="field"><label>Nome da matéria</label><input name="subjectName" value="${esc(selected.name)}" maxlength="70" required></div><div class="field"><label>Nota máxima</label><input name="subjectMax" type="number" step="any" value="${Number(selected.max) || 10}" required></div></div><p class="notice warning">A nota máxima deve estar entre 0 e 10. Valores fora desse intervalo não serão salvos.</p>
      <div class="inline-actions"><button class="button success" type="submit">Salvar</button><button class="button danger" type="button" data-action="subject-remove" data-id="${school.id}" data-area="${esc(selected.areaId)}" data-subject="${esc(selected.id)}">Excluir</button></div>
    </form>` : `<div class="card card-pad empty"><strong>Nenhuma matéria cadastrada.</strong>Adicione uma disciplina a uma área abaixo.</div>`;
    return `<section class="stack"><div class="card card-pad"><div class="ranking-config-heading"><div><h2>Componentes Curriculares</h2><p class="muted small">Escolha uma matéria para editar, alterar sua nota máxima ou removê-la.</p></div><span class="pill">${subjectCount} matérias</span></div>
      <div class="ranking-filters">
        ${subjects.length ? `<div class="field"><label>Matéria</label><select data-action="ranking-subject-select" data-school="${school.id}" data-panel="ranking-subjects" aria-label="Selecionar matéria para editar"><option value="" disabled>Selecione uma matéria</option>${subjectOptions}</select></div>` : ""}
        <form data-form="ranking-scale" data-id="${school.id}" class="ranking-scale-filter"><div class="field"><label>Escala máxima da nota geral</label><input type="number" name="scaleMax" step="any" value="${Number(ranking.scaleMax || 10)}" required><small class="muted">Use um valor entre 0 e 10.</small></div><button class="button success" type="submit">Salvar</button></form>
      </div>
    </div>${selectedForm}</section>`;
  }
  function renderAdminGrades(school, selectedSubjectId) {
    const ranking = rankingConfigFor(school);
    const subjects = ranking.areas.flatMap(area => area.subjects.map(subject => ({ ...subject, areaId: area.id, areaName: area.name })));
    const selected = subjects.find(subject => subject.id === selectedSubjectId) || subjects[0];
    const selectedArea = ranking.areas.find(area => area.id === selected?.areaId) || ranking.areas.find(area => area.subjects.length);
    const members = school.memberIds.map(userId => db.users.find(user => user.id === userId)).filter(member => member && member.id !== currentUser().id);
    const areaOptions = ranking.areas.filter(area => area.subjects.length).map(area => `<option value="${esc(area.id)}" ${selectedArea?.id === area.id ? "selected" : ""}>${esc(area.name)}</option>`).join("");
    const subjectOptions = (selectedArea?.subjects || []).map(subject => `<option value="${esc(subject.id)}" ${selected?.id === subject.id ? "selected" : ""}>${esc(subject.name)}</option>`).join("");
    const periodLabels = ["1º período", "2º período", "3º período", "4º período"];
    const gradeFor = (memberId, periodIndex) => school.periodGrades?.[memberId]?.[selected?.id]?.[periodIndex] ?? (periodIndex === 0 ? school.grades?.[memberId]?.[selected?.id] ?? "" : "");
    const recoveryFor = (memberId, periodIndex) => {
      const recovery = school.recoveryGrades?.[memberId]?.[selected?.id];
      return recovery && typeof recovery === "object" ? recovery[`p${periodIndex + 1}`] ?? "" : periodIndex === 0 ? recovery ?? "" : "";
    };
    const gradeTable = selected ? `<form data-form="grades" data-id="${school.id}" class="stack"><div class="table-wrap"><table><thead><tr><th>Estudante</th>${periodLabels.map((label, index) => `<th>${label}</th><th>Recuperação ${index + 1}</th>`).join("")}</tr></thead><tbody>${members.map(member => `<tr><td>${esc(member.name)}</td>${periodLabels.map((label, index) => `<td><input class="input grade-input" style="max-width:100px;padding:8px" name="${esc(member.id)}:${esc(selected.id)}:p${index + 1}" type="number" step="any" value="${gradeFor(member.id, index)}" aria-label="${label} de ${esc(member.name)} em ${esc(selected.name)}"></td><td><input class="input grade-input recovery-input" style="max-width:100px;padding:8px" name="${esc(member.id)}:${esc(selected.id)}:r${index + 1}" type="number" step="any" value="${recoveryFor(member.id, index)}" aria-label="Recuperação do ${label} de ${esc(member.name)} em ${esc(selected.name)}"></td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="notice warning">Cada nota deve estar entre 0 e 10. A recuperação de cada período será aplicada à respectiva nota para calcular a média final.</p><button class="button" type="submit">Salvar notas desta matéria</button></form>` : `<div class="empty"><strong>Nenhuma matéria disponível.</strong>Cadastre uma matéria antes de lançar notas.</div>`;
    return `<section class="card card-pad"><div class="ranking-config-heading"><div><h2>Gerenciar notas</h2><p class="muted small">Selecione uma matéria e lance ou edite as notas dos alunos.</p></div><span class="pill">${subjects.length} matérias</span></div>
      ${subjects.length ? `<div class="ranking-grade-filters"><div class="field"><label>Área</label><select data-action="ranking-area-select" data-school="${school.id}" data-panel="ranking-grades" aria-label="Selecionar área">${areaOptions}</select></div><div class="field"><label>Matéria</label><select data-action="ranking-subject-select" data-school="${school.id}" data-panel="ranking-grades" aria-label="Selecionar matéria">${subjectOptions}</select></div></div>` : ""}
      ${members.length ? gradeTable : `<div class="empty"><strong>Esta escola ainda não tem membros.</strong></div>`}
    </section>`;
  }
  // Lista administradores atribuídos e solicitações de entrada pendentes.
  function renderAdminMembers(school) {
    const assignedAdmins = (school.adminIds || []).map(userId => db.users.find(user => user.id === userId)).filter(Boolean);
    // Recupera solicitações pendentes ou inicia uma lista vazia.
    const pending = school.pendingIds || [];
    const invites = school.invites || [];
    const inviteStatus = invite => invite.revokedAt ? "Revogado"
      : invite.usedAt ? `Utilizado por ${memberName(invite.usedBy)}`
        : new Date(invite.expiresAt).getTime() <= Date.now() ? "Expirado" : "Disponível";
    return `<section class="card card-pad"><h2>Administradores da sala (${assignedAdmins.length})</h2><div class="stack">${assignedAdmins.length ? assignedAdmins.map(admin => `<article class="row between member-row"><div class="row">${avatar(admin)}<div><strong>${esc(admin.name)}</strong><div class="muted small">@${esc(admin.username)}</div></div></div>${admin.id !== currentUser().id ? `<button type="button" class="button danger" data-action="member-admin-revoke" data-id="${admin.id}" data-school="${school.id}">Retirar acesso</button>` : `<span class="pill">Você</span>`}</article>`).join("") : `<p class="muted small">Nenhum administrador de sala atribuído.</p>`}</div></section>
      <section class="card card-pad"><div class="row between"><div><h2>Convites para alunos</h2><p class="muted small">Cada link pode ser usado uma vez, expira em 24 horas e gera uma solicitação para aprovação.</p></div><button type="button" class="button" data-action="invite-create" data-school="${school.id}">Gerar convite</button></div>${!SHEETS_MODE ? `<p class="muted small">No modo local, os convites ficam neste navegador e não são seguros para uso público.</p>` : ""}<div class="stack">${invites.length ? invites.map(invite => {
        const status = inviteStatus(invite);
        const canRevoke = !invite.usedAt && !invite.revokedAt && status !== "Expirado";
        return `<article class="row between member-row"><div><strong>${esc(status)}</strong><div class="muted small">Criado: ${esc(dateLabel(invite.createdAt))} · Expira: ${esc(dateLabel(invite.expiresAt))}</div></div>${canRevoke ? `<button type="button" class="button danger" data-action="invite-revoke" data-id="${esc(invite.id)}" data-school="${esc(school.id)}">Revogar</button>` : ""}</article>`;
      }).join("") : `<p class="muted small">Nenhum convite criado para esta sala.</p>`}</div></section>
      ${pending.length ? `<section class="card card-pad"><h2>Solicitações pendentes (${pending.length})</h2>${pending.map(userId => `<div class="row between"><span>${esc(memberName(userId))}</span><button class="button" data-action="member-approve" data-id="${userId}" data-school="${school.id}">Aprovar</button></div>`).join("")}</section>` : ""}`;
  }
  // Lista os membros da sala e permite editar seus dados ou retirar a associação.
  function renderAdminMemberManagement(school) {
    const members = (school.memberIds || [])
      .map(userId => db.users.find(member => member.id === userId))
      .filter(member => member && member.accountType !== "chief-admin")
      .sort((left, right) => left.name.localeCompare(right.name));
    const rows = members.map(member => {
      const access = (school.adminIds || []).includes(member.id)
        ? "Administrador desta sala"
        : member.accountType === "admin" ? "Conta administrativa" : "Membro";
      const actions = member.id === currentUser().id
        ? `<span class="pill">Você</span>`
        : `<div class="inline-actions"><button type="button" class="button secondary" data-action="member-edit" data-id="${esc(member.id)}" data-school="${esc(school.id)}">Editar configuração</button><button type="button" class="button danger" data-action="member-remove" data-id="${esc(member.id)}" data-school="${esc(school.id)}">Retirar da sala</button></div>`;
      return `<article class="row between member-row"><div class="row">${avatar(member)}<div><strong>${esc(member.name)}</strong><div class="muted small">@${esc(member.username)} · ${access}</div></div></div>${actions}</article>`;
    }).join("");
    const managedSchools = db.schools.filter(item => canAdmin(item, currentUser()));
    const transferAssignments = managedSchools.flatMap(source => (source.memberIds || [])
      .map(userId => ({ student: db.users.find(member => member.id === userId), source }))
      .filter(({ student }) => student && !["admin", "chief-admin"].includes(student.accountType)));
    const transferForm = transferAssignments.length > 0 && managedSchools.length > 1
      ? `<section class="card card-pad"><h2>Remanejamento de aluno</h2><p class="muted small">Selecione um aluno e transfira-o de uma sala administrada para outra. As notas e situações da sala de origem também serão transferidas.</p><form data-form="student-transfer" class="form-grid"><div class="field"><label>Aluno e sala de origem</label><select name="assignment" required><option value="">Selecione o aluno</option>${transferAssignments.map(({ student, source }) => `<option value="${esc(`${student.id}:${source.id}`)}">${esc(student.name)} · ${esc(source.name)}</option>`).join("")}</select></div><div class="field"><label>Sala de destino</label><select name="destinationId" required><option value="">Selecione a sala</option>${managedSchools.map(item => `<option value="${esc(item.id)}">${esc(item.name)} · Sala ${esc(item.institution || "sem número")}</option>`).join("")}</select></div><button class="button" type="submit">Remanejar aluno</button></form></section>`
      : managedSchools.length > 1
        ? `<section class="card card-pad"><h2>Remanejamento de aluno</h2><p class="notice warning">Não há alunos disponíveis para remanejar entre as salas administradas.</p></section>`
        : `<section class="card card-pad"><h2>Remanejamento de aluno</h2><p class="notice warning">É necessário administrar pelo menos duas salas para remanejar um aluno.</p></section>`;
    return `${transferForm}<section class="card card-pad"><h2>Gerenciar membros (${members.length})</h2><p class="muted small">Edite nome, usuário, e-mail, biografia e preferência de ranking. O e-mail pode ficar em branco para manter o atual. Retirar um membro também apaga notas e situações de prova desta sala, mas não exclui a conta do sistema.</p>${isChiefAdmin(currentUser()) ? `<p class="notice warning">Somente JOHN pode rebaixar contas administrativas. A promoção de contas continua pelo cadastro administrativo.</p>` : ""}<div class="stack">${rows || `<div class="empty"><strong>Esta sala ainda não tem membros para gerenciar.</strong></div>`}</div></section>`;
  }
  // Exibe formulário de criação e lista de eventos com ações de editar e excluir.
  function renderAdminEvents(school) {
    // Cria campos para evento novo e botões para editar ou excluir os eventos já salvos.
    return `<section class="card card-pad"><h2>${school.events.length ? "Eventos" : "Criar evento"}</h2><form data-form="event" data-id="${school.id}"><div class="form-grid"><div class="field"><label>Título *</label><input name="title" required maxlength="100"></div><div class="field"><label>Data *</label><input name="date" type="date" required></div><div class="field"><label>Horário</label><input name="time" type="time"></div><div class="field"><label>Local ou formato</label><input name="location" maxlength="120"></div><div class="field span-2"><label>Descrição</label><textarea name="description" maxlength="800"></textarea></div></div><button class="button" type="submit">Criar evento</button></form>${school.events.length ? `<div class="stack" style="margin-top:22px">${school.events.map(event => `<article class="row between"><div><strong>${esc(event.title)}</strong><div class="muted small">${esc(event.date)} ${esc(event.time || "")}</div></div><div class="inline-actions"><button class="button secondary" data-action="event-edit" data-id="${event.id}" data-school="${school.id}">Editar</button><button class="button danger" data-action="event-delete" data-id="${event.id}" data-school="${school.id}">Excluir</button></div></article>`).join("")}</div>` : ""}</section>`;
  }
  // Exibe formulário de envio e gerenciamento de arquivos compartilhados da escola.
  function renderAdminFiles(school) {
    // Exibe envio de material, categoria e botões de edição/exclusão para arquivos existentes.
    return `<section class="card card-pad"><h2>Adicionar arquivo</h2><form data-form="file" data-id="${school.id}"><div class="field"><label>Arquivo (até 500 KB)</label><input type="file" name="file" required></div><div class="field"><label>Categoria</label><input name="category" maxlength="50" placeholder="Ex.: Material didático"></div><button class="button" type="submit">Enviar arquivo</button></form>${school.files.length ? `<div class="stack" style="margin-top:20px">${school.files.map(file => `<div class="row between"><div><strong>${esc(file.name)}</strong><span class="muted small"> · ${esc(file.category || "Geral")}</span></div><div class="inline-actions"><button class="button secondary" data-action="file-edit" data-id="${file.id}" data-school="${school.id}">Editar categoria</button><button class="button danger" data-action="file-delete" data-id="${file.id}" data-school="${school.id}">Excluir</button></div></div>`).join("")}</div>` : `<p class="muted small" style="margin-top:18px">Nenhum arquivo enviado.</p>`}</section>`;
  }
  // Monta o formulário administrativo para editar nome, instituição, descrição e capa.
  function renderAdminAbout(school) {
    // Preenche o formulário com os dados atuais para edição da página Sobre.
    return `<section class="card card-pad"><h2>Informações da sala</h2><form data-form="school-about" data-id="${school.id}"><div class="field"><label>Nome do Curso</label><input name="name" required maxlength="100" value="${esc(school.name)}"></div><div class="field"><label>Número de Sala</label><input name="institution" maxlength="100" value="${esc(school.institution || "")}"></div><div class="field"><label>Descrição</label><textarea name="description" maxlength="600">${esc(school.description || "")}</textarea></div><div class="field"><label>Imagem da sala (até 500 KB)</label><input name="cover" type="file" accept="image/*"></div><button class="button" type="submit">Salvar informações</button></form></section>`;
  }
  // Exibe a troca de senha de acesso e a lista de denúncias da escola.
  function renderAdminSecurity(school) {
    // Filtra denúncias relacionadas à escola e mostra o formulário para atualizar a senha.
    const securityNotice = "Esta senha é protegida por hash apenas no armazenamento local. O modo atual não oferece proteção contra alterações no navegador.";
    return `<section class="card card-pad"><h2>Segurança da escola</h2><form data-form="school-security" data-id="${school.id}"><div class="field"><label>Nova senha de acesso</label><input name="password" type="password" minlength="8" placeholder="Mínimo 8 caracteres"></div><p class="notice warning">${securityNotice}</p><button class="button" type="submit">Atualizar senha</button></form><hr style="border-color:var(--border);margin:24px 0"><h3>Denúncias</h3>${db.reports.filter(report => report.schoolId === school.id).length ? db.reports.filter(report => report.schoolId === school.id).map(report => `<div class="card card-pad"><p>${esc(report.reason)}</p><button class="button secondary" data-action="report-resolve" data-id="${report.id}">Marcar como analisada</button></div>`).join("") : `<p class="muted small">Nenhuma denúncia pendente.</p>`}</section>`;
  }
  // Permite configurar a sala, a lista de alunos e as situações de prova.
  function renderAdminSettings(school) {
    const memberIds = school.memberIds || [];
    const students = memberIds.map(userId => db.users.find(user => user.id === userId))
      .filter(user => user && !["admin", "chief-admin"].includes(user.accountType));
    const candidates = db.users
      .filter(user => !["admin", "chief-admin"].includes(user.accountType) && !memberIds.includes(user.id))
      .sort((left, right) => left.name.localeCompare(right.name));
    const subjects = rankingConfigFor(school).areas.flatMap(area => area.subjects);
    const pendingStatuses = new Set(["absent", "missed", "no-grade"]);
    const statusOptions = [
      ["", "Sem marcação"],
      ["absent", "Ausente"],
      ["missed", "Faltou à prova"],
      ["no-grade", "Sem nota"]
    ];
    const studentStatusRows = students.map(student => {
      const statuses = school.gradeStatuses?.[student.id] || {};
      const pendingCount = subjects.filter(subject => pendingStatuses.has(statuses[subject.id])).length;
      return `<details class="card card-pad"><summary><strong>${esc(student.name)}</strong> <span class="muted small">@${esc(student.username)} · ${pendingCount ? `${pendingCount} pendência(s)` : "sem pendências marcadas"}</span></summary>
        ${subjects.length ? `<div class="form-grid" style="margin-top:16px">${subjects.map(subject => `<div class="field"><label>${esc(subject.name)}</label><select name="status:${esc(student.id)}:${esc(subject.id)}" aria-label="Situação de ${esc(student.name)} em ${esc(subject.name)}">${statusOptions.map(([value, label]) => `<option value="${value}" ${(statuses[subject.id] || "") === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>`).join("")}</div>` : `<p class="muted small" style="margin-top:12px">Configure as disciplinas no painel Ranking antes de registrar situações de prova.</p>`}
        <button type="button" class="button danger" style="margin-top:14px" data-action="member-remove" data-id="${student.id}" data-school="${school.id}">Retirar aluno da sala</button>
      </details>`;
    }).join("");
    const addStudentForm = candidates.length
      ? `<form data-form="room-student-add" data-id="${school.id}" class="form-grid"><div class="field"><label>Adicionar aluno já cadastrado</label><select name="userId" required><option value="">Selecione um aluno</option>${candidates.map(student => `<option value="${student.id}">${esc(student.name)} (@${esc(student.username)})</option>`).join("")}</select></div><button class="button" type="submit" style="align-self:end">Adicionar aluno</button></form>`
      : `<p class="muted small">Não há outras contas de aluno disponíveis para adicionar.</p>`;
    return `<section class="card card-pad"><h2>Configurações da sala</h2><p class="muted small">Escolha como novos membros entram e quem pode ver o ranking.</p><form data-form="school-settings" data-id="${school.id}"><div class="field"><label>Privacidade da sala</label><select name="visibility"><option value="private" ${school.isPrivate !== false ? "selected" : ""}>Privada — entrada com senha</option><option value="open" ${school.isPrivate === false ? "selected" : ""}>Aberta — entrada livre</option></select></div><label class="row settings-toggle"><input type="checkbox" name="approval" ${school.requireApproval ? "checked" : ""}> Exigir aprovação para novos membros</label><div class="field" style="margin-top:18px"><label>Visibilidade do ranking</label><select name="rankingVisibility"><option value="members" ${school.ranking?.visibility !== "admin" ? "selected" : ""}>Membros da escola</option><option value="admin" ${school.ranking?.visibility === "admin" ? "selected" : ""}>Somente administradores</option></select></div><button class="button" type="submit">Salvar configurações</button></form></section>
      <section class="card card-pad"><h2>Alunos da sala (${students.length})</h2><p class="muted small">Adicione contas existentes ou retire alunos. Ao retirar alguém, as notas e situações registradas nesta sala também são apagadas.</p>${addStudentForm}<div class="stack" style="margin-top:18px">${students.length ? `<form data-form="grade-statuses" data-id="${school.id}" class="stack">${studentStatusRows}<button class="button" type="submit">Salvar situações das provas</button></form>` : `<div class="empty"><strong>Ainda não há alunos na sala.</strong></div>`}</div><p class="notice warning" style="margin-top:16px">Ausente, faltou à prova e sem nota ficam visíveis somente aos administradores. Enquanto houver uma dessas situações em uma disciplina, o aluno fica fora do ranking até a situação ser alterada ou uma nota ser lançada.</p></section>`;
  }
  // Retorna as configurações iniciais do ranking para uma escola recém-criada.
  function defaultRanking() {
    return {
      scaleMax: 10,
      visibility: "members",
      areas: [
        { id: "humanas", name: "Humanas", subjects: [{ id: "historia", name: "História", max: 10 }, { id: "geografia", name: "Geografia", max: 10 }, { id: "filosofia", name: "Filosofia", max: 10 }, { id: "sociologia", name: "Sociologia", max: 10 }] },
        { id: "natureza", name: "Natureza", subjects: [{ id: "biologia", name: "Biologia", max: 10 }, { id: "fisica", name: "Física", max: 10 }, { id: "quimica", name: "Química", max: 10 }] },
        { id: "linguagens", name: "Linguagens", subjects: [{ id: "portugues", name: "Língua Portuguesa", max: 10 }, { id: "literatura", name: "Literatura", max: 10 }, { id: "ingles", name: "Língua Inglesa", max: 10 }, { id: "arte", name: "Arte", max: 10 }, { id: "educacao-fisica", name: "Educação Física", max: 10 }] },
        { id: "matematica", name: "Matemática", subjects: [{ id: "matematica", name: "Matemática", max: 10 }] },
        { id: "base-tecnica", name: "Base técnica", subjects: [{ id: "componente-tecnico", name: "Componente técnico", max: 10 }] }
      ]
    };
  }

  // Monta o perfil com publicações próprias, salvas ou curtidas e seus indicadores.
  function renderProfile() {
    const user = currentUser();
    const profileSchools = db.schools
      .filter(school => isMember(school, user) || (school.pendingIds || []).includes(user.id))
      .sort((left, right) => left.name.localeCompare(right.name));
    const schoolCards = profileSchools.length ? profileSchools.map(school => {
      const pending = (school.pendingIds || []).includes(user.id) && !isMember(school, user);
      const administrator = !pending && canAdmin(school, user);
      const status = pending ? "Aguardando aprovação" : administrator ? "Administrador" : "Aluno adicionado";
      const statusClass = pending ? "warning" : administrator ? "success" : "";
      return `<article class="card card-pad row between"><div><h2>${esc(school.name)}</h2><p class="muted small">${esc(school.roomType || "Sala")}${school.institution ? ` · Sala ${esc(school.institution)}` : ""}</p></div><span class="pill ${statusClass}">${status}</span><a class="button secondary" href="#/school/${school.id}">Abrir sala</a></article>`;
    }).join("") : `<div class="card empty"><strong>Você ainda não está em nenhuma sala.</strong>As salas adicionadas ou aguardando aprovação aparecerão aqui.</div>`;
    shell(`<main class="main profile-layout"><aside class="profile-sidebar card"><div class="profile-avatar">${avatar(user)}</div><h1>${esc(user.name)}</h1><p class="muted">@${esc(user.username)}</p>${user.bio ? `<p class="profile-bio">${esc(user.bio)}</p>` : ""}<div class="profile-stats"><div><strong>${profileSchools.length}</strong><span>Salas</span></div></div><div class="profile-edit-actions"><button class="button secondary" data-action="profile-edit">Editar perfil</button><label class="button secondary" for="avatar-upload">Alterar foto</label><input id="avatar-upload" type="file" accept="image/*" hidden data-action="avatar-upload"></div></aside><section class="profile-content"><div class="page-heading"><div><h2>Minhas salas</h2><p class="muted">Salas em que você está adicionado e o status da sua participação.</p></div></div><div class="stack">${schoolCards}</div></section></main>`);
  }
  // Cria uma miniatura clicável de publicação na grade do perfil.
  function profilePostCard(post) {
    // Escolhe prévia de imagem, ícone de vídeo/arquivo ou trecho do texto da publicação.
    const preview = post.attachment?.type.startsWith("image/") ? `<img src="${post.attachment.data}" alt="">` :
      post.attachment?.type.startsWith("video/") ? `<span class="profile-media-icon" aria-hidden="true">▶</span>` :
        post.attachment ? `<span class="profile-media-icon" aria-hidden="true">▤</span>` : `<p>${esc(post.text.slice(0, 150))}</p>`;
    // Liga a miniatura à publicação completa e exibe uma legenda segura.
    return `<a class="profile-post-card" href="#/post/${post.id}"><div class="profile-post-preview">${preview}</div><span class="profile-post-caption">${esc(post.text || post.attachment?.name || "Publicação")}</span></a>`;
  }
  // Exibe instruções de uso, armazenamento e orientações de privacidade.
  function renderHelp() {
    const storageInfo = `<article class="card card-pad"><h2>Armazenamento somente local</h2><p>Contas, escolas, publicações e configurações ficam apenas no armazenamento deste navegador.</p><p>Não existe banco remoto, sincronização entre dispositivos ou autenticação de produção.</p></article>`;
    const privacyInfo = "Não cadastre senhas reais, dados sensíveis ou informações de menores neste protótipo. A interface local não pode garantir as permissões e a privacidade exigidas para uma rede social real.";
    const localStorageInfo = "O conteúdo fica somente no armazenamento deste navegador. Limpar os dados do navegador pode removê-lo.";
    const canPublishAnnouncements = db.schools.some(school => canAdmin(school));
    const tabs = `<div class="profile-tabs" role="tablist" aria-label="Seções de avisos e ajuda">
      <button type="button" class="${helpTab === "announcements" ? "active" : ""}" data-action="help-tab" data-tab="announcements" role="tab" aria-selected="${helpTab === "announcements"}">Avisos</button>
      <button type="button" class="${helpTab === "guides" ? "active" : ""}" data-action="help-tab" data-tab="guides" role="tab" aria-selected="${helpTab === "guides"}">Orientações</button>
    </div>`;
    const announcements = (db.announcements || []).slice().sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    const helpContent = helpTab === "announcements"
      ? `<section class="stack" role="tabpanel">
          ${canPublishAnnouncements ? `<article class="card card-pad"><h2>Publicar aviso</h2><form data-form="announcement-create">
            <div class="field"><label for="announcement-title">Título</label><input id="announcement-title" name="title" required maxlength="100"></div>
            <div class="field"><label for="announcement-message">Aviso</label><textarea id="announcement-message" name="message" required maxlength="2000" placeholder="Escreva o aviso para a comunidade..."></textarea></div>
            <button class="button" type="submit">Publicar aviso</button>
          </form></article>` : `<p class="notice">Apenas administradores de escolas podem publicar avisos.</p>`}
          ${announcements.length ? announcements.map(announcement => `<article class="card card-pad">
            <div class="row between"><h2>${esc(announcement.title)}</h2>${canPublishAnnouncements ? `<button type="button" class="button danger" data-action="announcement-delete" data-id="${esc(announcement.id)}">Remover</button>` : ""}</div>
            <p>${esc(announcement.message).replace(/\n/g, "<br>")}</p>
            <p class="muted small">Publicado por ${esc(announcement.authorName || memberName(announcement.authorId))} · ${esc(dateLabel(announcement.createdAt))}</p>
          </article>`).join("") : `<div class="card empty"><strong>Nenhum aviso publicado.</strong>Os avisos da comunidade aparecerão aqui.</div>`}
        </section>`
      : `<section class="stack" role="tabpanel">
          <article class="card card-pad"><h2>Como usar</h2><p>Use Ranking para encontrar ou criar uma sala. Dentro dela, acesse Ranking e Sobre.</p><p>${localStorageInfo}</p></article>
          ${storageInfo}
          <article class="card card-pad"><h2>Privacidade e permissões</h2><p>${privacyInfo}</p></article>
          <article class="card card-pad"><h2>Denunciar publicação</h2><p class="muted small">Use o ícone de bandeira no conteúdo que deseja reportar. Denúncias locais só são visíveis aos administradores desta demonstração.</p></article>
        </section>`;
    shell(`<main class="main narrow"><div class="page-heading"><div><h1>Avisos e Ajuda</h1><p class="muted">Avisos, orientações de uso e cuidado com sua conta.</p></div></div>${authNotice()}
      ${tabs}${helpContent}</main>`);
  }

  // Abre uma janela modal com título, conteúdo e botões opcionais de confirmação.
  function openModal(title, body, submitLabel = "") {
    modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="row between"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button" type="button" data-action="modal-close" aria-label="Fechar">×</button></div>${body}${submitLabel ? `<div class="modal-footer"><button class="button secondary" type="button" data-action="modal-close">Cancelar</button><button class="button" type="button" data-action="modal-submit">${esc(submitLabel)}</button></div>` : ""}</section></div>`;
  }
  // Fecha a janela modal removendo seu conteúdo da página.
  function closeModal() { modalRoot.innerHTML = ""; }
  // Converte um arquivo em texto para armazená-lo no banco ativo.
  function fileToData(file) {
    return new Promise((resolve, reject) => {
      // Recusa arquivos acima do limite antes de tentar carregá-los.
      if (file.size > MAX_UPLOAD_BYTES) return reject(new Error("O arquivo excede o limite de 500 KB."));
      const reader = new FileReader();
      // Devolve os dados do arquivo quando a leitura termina.
      reader.onload = () => resolve(reader.result);
      // Informa ao fluxo que a leitura do arquivo falhou.
      reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
      // Lê o arquivo como Data URL para permitir sua exibição ou download.
      reader.readAsDataURL(file);
    });
  }
  // Cria o formulário modal para publicar texto ou anexar um arquivo ao feed.
  function createPostModal(schoolId = "") {
    openModal("Criar publicação", `<form id="post-form"><div class="field"><label>Publicar em</label><select name="schoolId"><option value="">Feed geral</option>${db.schools.filter(school => isMember(school)).map(school => `<option value="${school.id}" ${school.id === schoolId ? "selected" : ""}>${esc(school.name)}</option>`).join("")}</select></div><div class="field"><label>Texto</label><textarea name="text" maxlength="3000" placeholder="Compartilhe algo..."></textarea></div><div class="field"><label>Imagem, vídeo ou documento (até 500 KB)</label><input name="attachment" type="file" accept="image/*,video/*,.pdf,.doc,.docx,.txt"></div><div id="post-preview" class="muted small"></div></form>`, "Publicar");
    const input = document.querySelector('#post-form input[type="file"]');
    input.addEventListener("change", () => document.getElementById("post-preview").textContent = input.files[0]?.name || "");
  }
  // Converte os campos de qualquer formulário para um objeto simples de valores.
  function defaultSchoolForm(form) { return Object.fromEntries(new FormData(form).entries()); }

  // Direciona o envio dos formulários do site para a rotina correspondente.
  async function handleSubmit(form) {
    // Lê o tipo do formulário para escolher qual operação da comunidade executar.
    const kind = form.dataset.form;
    // Login e cadastro usam a rotina específica que valida a sessão e a senha.
    if (["login", "register", "admin-key", "admin-login", "admin-register"].includes(kind)) return handleAuth(form);
    if (kind === "invite-request") {
      const fields = Object.fromEntries(new FormData(form).entries());
      const user = currentUser();
      const submitButton = form.querySelector('button[type="submit"]');
      if (!user) return setRoute("/login");
      if (submitButton) submitButton.disabled = true;
      try {
        const result = SHEETS_MODE
          ? await runSheetsMethod("requestRoomInvite", localStorage.getItem(SHEETS_SESSION_KEY), user.id, fields.token)
          : requestLocalRoomInvite(fields.token, user);
        const school = getSchool(result.schoolId);
        if (!school) throw new Error("A sala deste convite não está disponível.");
        if (result.status === "member") {
          school.memberIds ||= [];
          if (!school.memberIds.includes(user.id)) school.memberIds.push(user.id);
        } else {
          school.pendingIds ||= [];
          if (!school.pendingIds.includes(user.id)) school.pendingIds.push(user.id);
        }
        sessionStorage.removeItem(PENDING_INVITE_KEY);
        notify(result.status === "member" ? "Você já faz parte desta sala." : "Solicitação enviada para aprovação.", "success");
        setRoute(`/school/${school.id}`);
        render();
      } catch (error) {
        notify(error.message || "Não foi possível solicitar acesso.", "error");
      } finally {
        if (submitButton && form.isConnected) submitButton.disabled = false;
      }
      return;
    }
    // Converte os valores do formulário selecionado em propriedades acessíveis pelo nome.
    const fields = defaultSchoolForm(form);
    // Salva um comentário na publicação, abre sua lista de comentários e atualiza o feed.
    if (kind === "comment") {
      // Localiza a publicação que recebeu o comentário.
      const post = db.posts.find(item => item.id === form.dataset.id);
      // Interrompe se a publicação tiver sido removida antes do envio.
      if (!post) return;
      // Garante que publicações antigas também tenham uma lista de comentários.
      post.comments ||= [];
      // Insere o comentário com autor e horário de criação.
      post.comments.push({ id: id(), userId: currentUser().id, text: fields.text.trim(), createdAt: new Date().toISOString() });
      // Mantém a seção de comentários aberta após o envio.
      post.showComments = true;
      // Salva e redesenha a tela somente quando o armazenamento confirma sucesso.
      if (saveDB()) render();
    }
    if (kind === "announcement-create") {
      if (!canManageAnnouncements()) return notify("Apenas administradores de escolas podem publicar avisos.", "error");
      const title = fields.title.trim();
      const message = fields.message.trim();
      if (!title || !message) return notify("Preencha o título e o texto do aviso.", "error");
      const user = currentUser();
      const submitButton = form.querySelector('button[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      try {
        const announcement = SHEETS_MODE
          ? await runSheetsMethod("createAnnouncement", localStorage.getItem(SHEETS_SESSION_KEY), user.id, title, message)
          : { id: id(), title, message, authorId: user.id, authorName: user.name, createdAt: new Date().toISOString() };
        db.announcements ||= [];
        db.announcements.push(announcement);
        helpTab = "announcements";
        if (SHEETS_MODE || saveDB()) {
          render();
          notify("Aviso publicado.", "success");
        }
      } catch (error) {
        console.error("Não foi possível publicar o aviso.", error);
        notify(error.message || "Não foi possível publicar o aviso.", "error");
      } finally {
        if (submitButton && form.isConnected) submitButton.disabled = false;
      }
      return;
    }
    // Lê a imagem, cria a turma aberta e concede à conta criadora associação administrativa.
    if (kind === "school-create") {
      if (!canCreateRooms()) return notify("Apenas administradores podem criar salas.", "error");
      const cover = "";
      const isPrivate = false;
      const schoolSalt = "";
      const passwordHash = "";
      // Monta a escola com criador como membro e administrador e listas iniciais vazias.
      const school = { id: id(), name: fields.name.trim(), institution: fields.institution.trim(), creatorName: fields.creatorName.trim(), roomType: fields.roomType, description: fields.description.trim(), cover, isPrivate, salt: schoolSalt, passwordHash, requireApproval: false, memberIds: [currentUser().id], adminIds: [currentUser().id], pendingIds: [], events: [], files: [], grades: {}, gradeStatuses: {}, ranking: defaultRanking(), createdAt: new Date().toISOString() };
      // Acrescenta a nova escola à coleção mantida em memória.
      db.schools.push(school);
      // Registra o identificador da escola entre as permissões administrativas do criador.
      const user = currentUser(); user.adminIds ||= []; user.adminIds.push(school.id);
      // Salva os dados e abre o painel administrativo da escola criada.
      if (saveDB()) setRoute(`/admin/${school.id}`);
    }
    // Valida o acesso à escola por entrada livre ou por senha e pedido de aprovação.
    if (kind === "school-enter") {
      // Localiza a escola associada ao formulário de entrada.
      const school = getSchool(form.dataset.id);
      // Encerra se o registro da escola não existir.
      if (!school) return;
      try {
        if (school.isPrivate === false) {
          // Para escolas abertas, tenta entrar sem pedir senha.
          if (joinSchool(school)) return;
          // Atualiza o estado caso a entrada esteja aguardando aprovação.
          render();
          return;
        }
        // Compara a senha digitada ao hash armazenado para a escola privada.
        const passwordHash = await passwordDigest(fields.password, school.salt);
        const passwordIsValid = SHEETS_MODE
          ? await runSheetsMethod("verifySchoolPassword", localStorage.getItem(SHEETS_SESSION_KEY), currentUser().id, school.id, passwordHash)
          : passwordHash === school.passwordHash;
        if (!passwordIsValid) return notify("Senha incorreta. Confira com o administrador da escola.", "error");
        if (school.requireApproval && !canAdmin(school)) {
          // Inicializa a lista de solicitações para dados antigos.
          school.pendingIds ||= [];
          // Registra somente uma solicitação por usuário.
          if (!school.pendingIds.includes(currentUser().id)) school.pendingIds.push(currentUser().id);
          // Salva o pedido, informa a pessoa e atualiza o estado visual.
          if (saveDB()) { notify("Solicitação enviada para aprovação.", "success"); render(); }
          return;
        }
        // Adiciona à lista de membros quando a senha foi aceita e não há aprovação pendente.
        school.memberIds.push(currentUser().id);
        // Persiste a entrada e abre a página da escola.
        if (saveDB()) setRoute(`/school/${school.id}`);
      } catch (error) { notify(error.message, "error"); }
    }
    if (kind === "student-room-add") {
      const school = getSchool(fields.schoolId);
      const student = db.users.find(user => user.id === fields.userId);
      if (!canAdmin(school)) return notify("Somente administradores da sala podem adicionar alunos.", "error");
      if (!student || ["admin", "chief-admin"].includes(student.accountType)) return notify("Selecione uma conta de aluno válida.", "error");
      school.memberIds ||= [];
      if (school.memberIds.includes(student.id)) return notify("Esse aluno já está na sala.", "error");
      school.memberIds.push(student.id);
      school.pendingIds = (school.pendingIds || []).filter(userId => userId !== student.id);
      if (saveDB()) {
        closeModal();
        notify(`${student.name} foi adicionado à sala ${school.name}.`, "success");
        render();
      }
      return;
    }
    if (kind === "member-edit") {
      const school = getSchool(form.dataset.school);
      const member = db.users.find(item => item.id === form.dataset.member);
      const actor = currentUser();
      const fields = defaultSchoolForm(form);
      if (!canAdmin(school, actor) || !member || !(school.memberIds || []).includes(member.id) || member.accountType === "chief-admin") {
        return notify("Este membro não pode ser editado por esta conta.", "error");
      }
      const username = normalizeUsername(fields.username);
      const email = fields.email.trim().toLowerCase();
      const accountType = fields.accountType || member.accountType;
      if (username.length < 3 || username.length > 24 || !/^[a-z0-9_]+(?: [a-z0-9_]+)*$/.test(username)) return notify("O usuário deve ter de 3 a 24 caracteres e usar letras, números, _ ou espaços entre palavras.", "error");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return notify("Informe um e-mail válido.", "error");
      if (db.users.some(item => item.id !== member.id &&
          (String(item.username || "").toLowerCase() === username || (email && item.email && item.email.toLowerCase() === email)))) {
        return notify("Este usuário ou e-mail já está cadastrado.", "error");
      }
      if (accountType !== member.accountType &&
          (!isChiefAdmin(actor) || member.accountType !== "admin" || accountType !== "user")) {
        return notify("A promoção de contas administrativas deve ser feita pelo cadastro administrativo.", "error");
      }
      if (accountType !== member.accountType &&
          !confirm(`Rebaixar ${member.name} para usuário? O acesso administrativo será removido de todas as salas.`)) return;
      const profile = {
        name: fields.name.trim(),
        username,
        email,
        bio: fields.bio.trim(),
        hideRankingIdentity: fields.hideRankingIdentity === "on",
        accountType
      };
      try {
        if (SHEETS_MODE) {
          await runSheetsMethod("updateRoomMember", localStorage.getItem(SHEETS_SESSION_KEY), actor.id, school.id, member.id, profile);
        }
        member.name = profile.name;
        member.username = profile.username;
        if (profile.email) member.email = profile.email;
        member.bio = profile.bio;
        member.hideRankingIdentity = profile.hideRankingIdentity;
        if (accountType === "user" && member.accountType === "admin") {
          member.accountType = "user";
          member.adminIds = [];
          db.schools.forEach(item => {
            item.adminIds = (item.adminIds || []).filter(adminId => adminId !== member.id);
          });
        }
        if (!SHEETS_MODE && !saveDB()) {
          db = loadDB();
          return;
        }
        closeModal();
        notify("Configuração do membro atualizada.", "success");
        render();
      } catch (error) {
        console.error("Não foi possível atualizar o membro.", error);
        notify(error.message || "Não foi possível atualizar o membro.", "error");
      }
      return;
    }
    if (kind === "room-student-add") {
      const school = getSchool(form.dataset.id);
      const student = db.users.find(user => user.id === fields.userId);
      if (!canAdmin(school)) return notify("Somente administradores podem editar a sala.", "error");
      if (!student || ["admin", "chief-admin"].includes(student.accountType)) return notify("Selecione uma conta de aluno válida.", "error");
      school.memberIds ||= [];
      if (school.memberIds.includes(student.id)) return notify("Esse aluno já está na sala.", "error");
      school.memberIds.push(student.id);
      school.pendingIds = (school.pendingIds || []).filter(userId => userId !== student.id);
      if (saveDB()) { notify("Aluno adicionado à sala.", "success"); render(); }
      return;
    }
    if (kind === "student-transfer") {
      const [studentId, sourceId] = String(fields.assignment || "").split(":");
      const source = getSchool(sourceId);
      const destination = getSchool(fields.destinationId);
      const student = db.users.find(user => user.id === studentId);
      if (!canAdmin(source) || !canAdmin(destination)) return notify("Você só pode remanejar alunos entre salas que administra.", "error");
      if (!student || ["admin", "chief-admin"].includes(student.accountType)) return notify("Selecione uma conta de aluno válida.", "error");
      if (!source || !destination || source.id === destination.id) return notify("Escolha uma sala de destino diferente da sala de origem.", "error");
      if (!(source.memberIds || []).includes(student.id)) return notify("O aluno não pertence à sala de origem selecionada.", "error");
      destination.memberIds ||= [];
      if (destination.memberIds.includes(student.id)) return notify("Esse aluno já está na sala de destino.", "error");
      destination.grades ||= {};
      destination.gradeStatuses ||= {};
      destination.periodGrades ||= {};
      destination.recoveryGrades ||= {};
      if (source.grades?.[student.id]) destination.grades[student.id] = { ...source.grades[student.id] };
      else delete destination.grades[student.id];
      if (source.gradeStatuses?.[student.id]) destination.gradeStatuses[student.id] = { ...source.gradeStatuses[student.id] };
      else delete destination.gradeStatuses[student.id];
      if (source.periodGrades?.[student.id]) destination.periodGrades[student.id] = JSON.parse(JSON.stringify(source.periodGrades[student.id]));
      else delete destination.periodGrades[student.id];
      if (source.recoveryGrades?.[student.id]) destination.recoveryGrades[student.id] = { ...source.recoveryGrades[student.id] };
      else delete destination.recoveryGrades[student.id];
      source.memberIds = source.memberIds.filter(userId => userId !== student.id);
      if (source.grades) delete source.grades[student.id];
      if (source.gradeStatuses) delete source.gradeStatuses[student.id];
      if (source.periodGrades) delete source.periodGrades[student.id];
      if (source.recoveryGrades) delete source.recoveryGrades[student.id];
      source.pendingIds = (source.pendingIds || []).filter(userId => userId !== student.id);
      destination.memberIds.push(student.id);
      destination.pendingIds = (destination.pendingIds || []).filter(userId => userId !== student.id);
      if (saveDB()) { notify(`${student.name} foi remanejado para ${destination.name}.`, "success"); render(); }
      return;
    }
    if (kind === "grade-statuses") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem alterar situações de prova.", "error");
      const subjects = rankingConfigFor(school).areas.flatMap(area => area.subjects);
      const allowedStatuses = new Set(["", "absent", "missed", "no-grade"]);
      const changes = [];
      for (const [key, status] of Object.entries(fields)) {
        const [prefix, userId, subjectId] = key.split(":");
        if (prefix !== "status" || !school.memberIds.includes(userId) ||
            !subjects.some(subject => subject.id === subjectId) || !allowedStatuses.has(status)) {
          return notify("Há uma situação ou estudante inválido.", "error");
        }
        changes.push({ userId, subjectId, status });
      }
      school.gradeStatuses ||= {};
      changes.forEach(({ userId, subjectId, status }) => {
        school.gradeStatuses[userId] ||= {};
        if (status) school.gradeStatuses[userId][subjectId] = status;
        else delete school.gradeStatuses[userId][subjectId];
        if (!Object.keys(school.gradeStatuses[userId]).length) delete school.gradeStatuses[userId];
      });
      if (saveDB()) { notify("Situações salvas. Os alunos pendentes foram retirados do ranking.", "success"); render(); }
      return;
    }
    // Salva a escala, as áreas e as disciplinas editáveis do ranking.
    if (kind === "ranking-scale") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem configurar o ranking.", "error");
      const ranking = rankingConfigFor(school);
      const scaleMax = Number(fields.scaleMax);
      if (!Number.isFinite(scaleMax) || scaleMax < 0 || scaleMax > 10) return notify("Aviso: a escala máxima deve estar entre 0 e 10. A alteração não foi salva.", "warning");
      school.ranking = { ...ranking, scaleMax };
      if (saveDB()) { notify("Escala da nota geral salva.", "success"); render(); }
      return;
    }
    if (kind === "subject-config") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem editar matérias.", "error");
      const ranking = rankingConfigFor(school);
      const area = ranking.areas.find(item => item.id === form.dataset.area);
      const subject = area?.subjects.find(item => item.id === form.dataset.subject);
      const subjectName = fields.subjectName.trim();
      const subjectMax = Number(fields.subjectMax);
      if (!subject || !subjectName || !Number.isFinite(subjectMax) || subjectMax < 0 || subjectMax > 10) return notify("Aviso: a nota máxima deve estar entre 0 e 10. A alteração não foi salva.", "warning");
      subject.name = subjectName;
      subject.max = subjectMax;
      school.ranking = ranking;
      if (saveDB()) { notify("Matéria atualizada.", "success"); render(); }
      return;
    }
    if (kind === "subject-add") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem adicionar matérias.", "error");
      const ranking = rankingConfigFor(school);
      const area = ranking.areas.find(item => item.id === fields.areaId);
      const subjectName = fields.subjectName.trim();
      const subjectMax = Number(fields.subjectMax);
      if (!area || !subjectName || !Number.isFinite(subjectMax) || subjectMax < 0 || subjectMax > 10) return notify("Aviso: a nota máxima deve estar entre 0 e 10. A matéria não foi salva.", "warning");
      const subject = { id: id(), name: subjectName, max: subjectMax };
      area.subjects.push(subject);
      school.ranking = ranking;
      if (saveDB()) {
        notify("Matéria adicionada.", "success");
        setRoute(`/admin/${school.id}/ranking-subjects/${encodeURIComponent(subject.id)}`);
      }
      return;
    }
    if (kind === "ranking-config") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem configurar o ranking.", "error");
      const currentRanking = rankingConfigFor(school);
      const areas = currentRanking.areas.map(area => {
        const rows = [...form.querySelectorAll(`.subject-config-row[data-area="${area.id}"]`)];
        return {
          id: area.id,
          name: area.name,
          subjects: rows.map(row => ({
            id: row.dataset.subject,
            name: row.querySelector('[name="subjectName"]').value.trim(),
            max: Number(row.querySelector('[name="subjectMax"]').value)
          }))
        };
      });
      const subjects = areas.flatMap(area => area.subjects);
      const scaleMax = Number(fields.scaleMax);
      if (!Number.isFinite(scaleMax) || scaleMax < 0 || scaleMax > 10 ||
          areas.some(area => !area.subjects.length) ||
          subjects.some(subject => !subject.name || !Number.isFinite(subject.max) || subject.max < 0 || subject.max > 10) ||
          new Set(subjects.map(subject => subject.id)).size !== subjects.length) {
        return notify("Revise os nomes, áreas, escala e notas máximas das disciplinas.", "error");
      }
      school.ranking = { scaleMax, visibility: currentRanking.visibility || "members", areas };
      if (saveDB()) { notify("Áreas e disciplinas salvas; as notas existentes foram preservadas.", "success"); render(); }
    }
    // Valida e registra notas por estudante e disciplina.
    if (kind === "grades") {
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem registrar notas.", "error");
      const subjects = rankingConfigFor(school).areas.flatMap(area => area.subjects);
      const changes = [];
      for (const [key, value] of Object.entries(fields)) {
        const [userId, subjectId, assessment] = key.split(":");
        const subject = subjects.find(item => item.id === subjectId);
        if (userId === currentUser().id) return notify("O administrador não pode lançar notas para si mesmo.", "error");
        if (!school.memberIds.includes(userId) || !subject) return notify("Há uma disciplina ou estudante inválido.", "error");
        if (value === "") {
          changes.push({ userId, subjectId, assessment, score: null });
          continue;
        }
        const score = Number(value);
        if (!Number.isFinite(score) || score < 0 || score > Math.min(subject.max, 10)) return notify("Aviso: a nota deve estar entre 0 e 10. A nota não foi salva.", "warning");
        if (!["p1", "p2", "p3", "p4", "r1", "r2", "r3", "r4"].includes(assessment)) return notify("Há um período de avaliação inválido.", "error");
        changes.push({ userId, subjectId, assessment, score });
      }
      school.grades ||= {};
      school.periodGrades ||= {};
      school.recoveryGrades ||= {};
      changes.forEach(({ userId, subjectId, assessment, score }) => {
        school.grades[userId] ||= {};
        school.periodGrades[userId] ||= {};
        school.periodGrades[userId][subjectId] ||= {};
        school.recoveryGrades[userId] ||= {};
        if (assessment.startsWith("r")) {
          const legacyRecovery = school.recoveryGrades[userId][subjectId];
          const recoveryPeriods = legacyRecovery && typeof legacyRecovery === "object" ? legacyRecovery : {};
          if (score === null) delete recoveryPeriods[assessment.replace("r", "p")];
          else recoveryPeriods[assessment.replace("r", "p")] = score;
          if (Object.keys(recoveryPeriods).length) school.recoveryGrades[userId][subjectId] = recoveryPeriods;
          else delete school.recoveryGrades[userId][subjectId];
        } else if (score === null) {
          delete school.periodGrades[userId][subjectId][assessment];
        } else {
          school.periodGrades[userId][subjectId][assessment] = score;
        }
        const recoveryValues = school.recoveryGrades[userId][subjectId] || {};
        const periods = ["p1", "p2", "p3", "p4"].map(period => {
          const direct = school.periodGrades[userId][subjectId][period];
          const recovery = recoveryValues[period];
          if (Number.isFinite(direct) && Number.isFinite(recovery)) return Math.max(direct, recovery);
          return Number.isFinite(direct) ? direct : recovery;
        }).filter(Number.isFinite);
        const finalScore = periods.length ? periods.reduce((total, value) => total + value, 0) / periods.length : null;
        if (finalScore === null || finalScore === undefined) delete school.grades[userId][subjectId];
        else school.grades[userId][subjectId] = finalScore;
        if (school.gradeStatuses?.[userId]) {
          delete school.gradeStatuses[userId][subjectId];
          if (!Object.keys(school.gradeStatuses[userId]).length) delete school.gradeStatuses[userId];
        }
      });
      if (saveDB()) { notify("Notas salvas e ranking atualizado.", "success"); render(); }
    }
    // Cria um evento da escola com data, horário, local e descrição.
    if (kind === "event") {
      // Localiza a escola que receberá o evento.
      const school = getSchool(form.dataset.id);
      // Cria o evento usando os campos informados e marca a data de cadastro.
      school.events.push({ id: id(), title: fields.title.trim(), description: fields.description.trim(), date: fields.date, time: fields.time, location: fields.location.trim(), createdAt: new Date().toISOString() });
      // Salva o evento e atualiza a lista no painel.
      if (saveDB()) render();
    }
    // Atualiza os dados de um evento existente após confirmar permissão administrativa.
    if (kind === "event-update") {
      // Localiza a escola e, dentro dela, o evento que está sendo editado.
      const school = getSchool(form.dataset.id);
      const event = school?.events.find(item => item.id === form.dataset.event);
      // Impede alterações quando o evento não existe ou a pessoa não é administradora.
      if (!event || !canAdmin(school)) return;
      // Atualiza título, descrição e data com os valores normalizados do formulário.
      event.title = fields.title.trim(); event.description = fields.description.trim(); event.date = fields.date;
      // Atualiza horário e local/formato do evento.
      event.time = fields.time; event.location = fields.location.trim();
      // Fecha a janela de edição depois de aplicar os novos valores.
      closeModal();
      // Salva as mudanças e atualiza o painel.
      if (saveDB()) render();
    }
    // Lê e salva um arquivo na escola junto com categoria e identificação de quem enviou.
    if (kind === "file") {
      // Recupera a escola e o arquivo selecionado no formulário.
      const school = getSchool(form.dataset.id), file = form.elements.file.files[0];
      try {
        // Lê o arquivo e transforma seus dados para armazenamento local.
        const data = await fileToData(file);
        // Registra metadados, conteúdo e autor na lista de arquivos da escola.
        school.files.push({ id: id(), name: file.name, type: file.type, data, category: fields.category.trim(), userId: currentUser().id });
        // Persiste e atualiza a listagem após envio bem-sucedido.
        if (saveDB()) render();
      } catch (error) { notify(error.message, "error"); }
    }
    // Atualiza informações da escola e substitui a imagem de capa se uma nova foi enviada.
    if (kind === "school-about") {
      // Recupera a escola e a nova imagem de capa selecionada, se existir.
      const school = getSchool(form.dataset.id), coverFile = form.elements.cover.files[0];
      // Substitui a capa apenas quando foi enviada outra imagem.
      try { if (coverFile) school.cover = await fileToData(coverFile); } catch (error) { return notify(error.message, "error"); }
      // Atualiza os campos de texto da seção Sobre.
      school.name = fields.name.trim(); school.institution = fields.institution.trim(); school.description = fields.description.trim();
      // Salva e informa que os dados da escola foram atualizados.
      if (saveDB()) { notify("Informações atualizadas.", "success"); render(); }
    }
    // Altera privacidade, necessidade de aprovação e visibilidade do ranking da escola.
    if (kind === "school-settings") {
      // Recupera a escola e traduz a escolha de acesso em valor booleano.
      const school = getSchool(form.dataset.id);
      if (!canAdmin(school)) return notify("Somente administradores podem alterar as configurações da sala.", "error");
      const isPrivate = fields.visibility !== "open";
      // Não permite tornar privada uma escola sem senha configurada.
      if (isPrivate && !(school.hasPassword || school.passwordHash)) return notify("Defina uma senha na área Segurança antes de tornar a escola privada.", "error");
      // Salva modo de acesso e configuração de aprovação de novos membros.
      school.isPrivate = isPrivate;
      school.requireApproval = form.elements.approval.checked;
      // Garante uma configuração de ranking para escolas criadas em versões antigas.
      school.ranking ||= defaultRanking();
      // Aplica a visibilidade escolhida para a classificação da escola.
      school.ranking.visibility = fields.rankingVisibility;
      // Persiste as configurações e redesenha a tela.
      if (saveDB()) { notify("Configurações atualizadas.", "success"); render(); }
    }
    // Gera um novo hash para a senha de acesso da escola e salva a configuração.
    if (kind === "school-security") {
      // Localiza a escola a que pertence o formulário de senha.
      const school = getSchool(form.dataset.id);
      // Exige o mínimo de caracteres antes de calcular o hash.
      if (fields.password.length < 8) return notify("A senha precisa ter pelo menos 8 caracteres.", "error");
      // Gera novo salt e hash sem guardar a senha original.
      try { school.salt = id(); school.passwordHash = await passwordDigest(fields.password, school.salt); }
      catch (error) { return notify(error.message, "error"); }
      // Persiste a senha protegida e informa o resultado na tela.
      if (saveDB()) { notify("Configurações de acesso salvas.", "success"); render(); }
    }
  }

  // Valida e salva uma publicação geral ou vinculada a uma escola.
  async function handlePostCreate() {
    const form = document.getElementById("post-form");
    // Encerra sem ação quando o formulário de publicação não está aberto.
    if (!form) return;
    // Lê todos os campos preenchidos no modal de publicação.
    const fields = Object.fromEntries(new FormData(form).entries());
    // Obtém o arquivo selecionado para anexar à publicação, se houver.
    const attachmentFile = form.elements.attachment.files[0];
    // Exige texto ou arquivo para evitar publicar um cartão vazio.
    if (!fields.text.trim() && !attachmentFile) return notify("Adicione um texto ou anexo.", "error");
    let attachment = null;
    try {
      // Lê os dados do arquivo e guarda nome e tipo junto com seu conteúdo.
      if (attachmentFile) attachment = { name: attachmentFile.name, type: attachmentFile.type || "application/octet-stream", data: await fileToData(attachmentFile) };
    } catch (error) { return notify(error.message, "error"); }
    // Usa null para publicações do feed geral e o identificador selecionado para publicações escolares.
    const schoolId = fields.schoolId || null;
    // Confirma que a conta tem acesso à escola escolhida antes de vincular a publicação.
    if (schoolId && !isMember(getSchool(schoolId))) return notify("Você não tem acesso a esta escola.", "error");
    // Adiciona a publicação com listas de curtidas e comentários inicialmente vazias.
    db.posts.push({ id: id(), userId: currentUser().id, schoolId, text: fields.text.trim(), attachment, likes: [], comments: [], createdAt: new Date().toISOString() });
    // Fecha o modal depois de criar a publicação em memória.
    closeModal();
    // Salva e atualiza o feed após registrar a publicação.
    if (saveDB()) render();
  }
  // Abre o formulário para criar story pessoal ou associado a uma escola.
  async function handleStoryCreate() {
    openModal("Criar story", `<form id="story-form"><div class="field"><label>Texto (opcional)</label><textarea name="text" maxlength="500"></textarea></div><div class="field"><label>Imagem ou vídeo (até 500 KB)</label><input name="attachment" type="file" accept="image/*,video/*"></div><div class="field"><label>Escola (opcional)</label><select name="schoolId"><option value="">Story pessoal</option>${db.schools.filter(school => isMember(school)).map(school => `<option value="${school.id}">${esc(school.name)}</option>`).join("")}</select></div></form>`, "Compartilhar");
  }
  // Valida e salva um story que expira automaticamente após 24 horas.
  async function handleStorySubmit() {
    // Obtém o formulário modal do story aberto.
    const form = document.getElementById("story-form");
    // Lê campos textuais e o arquivo opcional do formulário.
    const fields = Object.fromEntries(new FormData(form).entries()), file = form.elements.attachment.files[0];
    // Impede o envio se não houver texto nem mídia.
    if (!fields.text.trim() && !file) return notify("Adicione texto ou um anexo ao story.", "error");
    // Inicializa o anexo como ausente até que um arquivo seja lido.
    let attachment = null;
    try {
      // Converte o arquivo escolhido para dados que podem ser armazenados no navegador.
      if (file) attachment = { name: file.name, type: file.type, data: await fileToData(file) };
    }
    catch (error) { return notify(error.message, "error"); }
    // Registra texto, mídia, autor e validade de 24 horas do story.
    db.stories.push({ id: id(), userId: currentUser().id, schoolId: fields.schoolId || null, text: fields.text.trim(), attachment, createdAt: Date.now(), expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    // Fecha o modal após criar o story.
    closeModal();
    // Persiste o story e redesenha a tela.
    if (saveDB()) render();
  }

  // Trata cliques em botões e links de ação usando delegação no conteúdo principal.
  async function onClick(event) {
    if (!event.target.closest(".global-search")) {
      studentSearchOpen = false;
      const dropdown = document.getElementById("global-search-results");
      if (dropdown) dropdown.innerHTML = "";
    }
    // Encontra o botão/link mais próximo que declara uma ação da aplicação.
    const target = event.target.closest("[data-action]");
    // Ignora cliques que não vieram de um controle marcado com uma ação.
    if (!target) return;
    // Lê o nome da ação e a conta atual para usar nos controles que exigem autenticação.
    const action = target.dataset.action, user = currentUser();
    if (action === "theme-toggle") {
      const nextTheme = currentTheme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, nextTheme);
      } catch (error) {
        console.error("Não foi possível salvar a preferência de tema.", error);
        notify("O tema foi alterado apenas nesta visita.", "error");
      }
      currentTheme = nextTheme;
      document.documentElement.dataset.theme = currentTheme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", currentTheme === "light" ? "#f7f8fc" : "#0b0920");
      const label = currentTheme === "dark" ? "Claro" : "Escuro";
      target.innerHTML = `<span aria-hidden="true">${currentTheme === "dark" ? "☼" : "☾"}</span><span>${label}</span>`;
      target.setAttribute("aria-label", `Mudar para tema ${label.toLowerCase()}`);
      target.title = `Mudar para tema ${label.toLowerCase()}`;
      return;
    }
    // Encerra a sessão local e volta à tela de entrada.
    if (action === "logout") {
      // Apaga o identificador de sessão deste navegador.
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SHEETS_SESSION_KEY);
      studentSearch = "";
      studentSearchOpen = false;
      adminGateOpen = false;
      adminGateKey = "";
      // Abre a rota de login e encerra o processamento do clique.
      setRoute("/login");
      return;
    }
    if (action === "invite-cancel") {
      sessionStorage.removeItem(PENDING_INVITE_KEY);
      setRoute(user ? "/schools" : "/login");
      return;
    }
    // Fecha o modal quando a ação de fechar ou cancelar é acionada.
    if (action === "modal-close") { closeModal(); return; }
    if (action === "student-search-more") {
      studentSearchOpen = false;
      setRoute("/students");
      render();
      return;
    }
    if (action === "student-search-result") {
      const student = db.users.find(item => item.id === target.dataset.id);
      if (!student || ["admin", "chief-admin"].includes(student.accountType)) return;
      studentSearchOpen = false;
      const dropdown = document.getElementById("global-search-results");
      if (dropdown) dropdown.innerHTML = "";
      const managedSchools = db.schools.filter(school => canAdmin(school, user));
      const availableSchools = managedSchools.filter(school => !(school.memberIds || []).includes(student.id));
      const roomAssignment = managedSchools.length
        ? availableSchools.length
          ? `<form id="student-room-add-form" data-form="student-room-add"><input type="hidden" name="userId" value="${esc(student.id)}"><div class="field"><label for="student-room-select">Adicionar este aluno a uma sala</label><select id="student-room-select" name="schoolId" required><option value="">Selecione uma sala</option>${availableSchools.map(school => `<option value="${esc(school.id)}">${esc(school.name)} · Sala ${esc(school.institution || "sem número")}</option>`).join("")}</select></div></form>`
          : `<p class="muted small">Este aluno já está em todas as salas que você administra.</p>`
        : "";
      openModal("Perfil do aluno", `<div class="row">${avatar(student, "large")}<div><strong>${esc(student.name || student.username || "Aluno")}</strong><div class="muted small">@${esc(student.username || "")}</div>${student.bio ? `<p class="muted">${esc(student.bio)}</p>` : ""}</div></div>${roomAssignment}`, availableSchools.length ? "Adicionar à sala" : "");
      if (availableSchools.length) modalRoot.querySelector('[data-action="modal-submit"]').dataset.submit = "student-room-add";
      return;
    }
    // Encaminha a confirmação do modal para o fluxo de publicação ou story aberto.
    if (action === "modal-submit") {
      // Se o modal contém uma publicação, processa o envio desse formulário.
      if (document.getElementById("post-form")) return handlePostCreate();
      // Se o modal contém um story, processa o envio desse formulário.
      if (document.getElementById("story-form")) return handleStorySubmit();
    }
    // Abre o formulário modal para criar uma publicação no feed geral ou da escola.
    if (action === "post-create") return createPostModal(target.dataset.school || "");
    // Abre o formulário de criação de story.
    if (action === "story-create") return handleStoryCreate();
    // Alterna a exibição dos comentários em uma publicação.
    if (action === "comments") {
      // Localiza a publicação que recebeu o clique em comentários.
      const post = db.posts.find(item => item.id === target.dataset.id);
      // Alterna a exibição dos comentários e atualiza a tela se o post existe.
      if (post) { post.showComments = !post.showComments; saveDB(); render(); }
    }
    // Alterna a curtida da conta atual e atualiza a contagem exibida.
    if (action === "like") {
      // Localiza a publicação para alterar a lista de curtidas.
      const post = db.posts.find(item => item.id === target.dataset.id);
      // Encerra a ação caso a publicação já não exista.
      if (!post) return;
      // Inicializa a lista para registros antigos que ainda não tenham curtidas.
      post.likes ||= [];
      // Remove a curtida atual se já existir; caso contrário, inclui a conta na lista.
      post.likes = post.likes.includes(user.id) ? post.likes.filter(idValue => idValue !== user.id) : [...post.likes, user.id];
      // Persiste a alteração e redesenha a contagem/estado do botão.
      if (saveDB()) render();
    }
    // Adiciona ou remove a publicação da lista de itens salvos no perfil.
    if (action === "save") {
      // Obtém o identificador da publicação e prepara a lista de salvos da conta.
      const postId = target.dataset.id; user.savedPostIds ||= [];
      // Remove o item se já estiver salvo ou adiciona se ainda não estiver na lista.
      user.savedPostIds = user.savedPostIds.includes(postId) ? user.savedPostIds.filter(value => value !== postId) : [...user.savedPostIds, postId];
      // Salva e atualiza o estado visual do botão de salvar.
      if (saveDB()) render();
    }
    // Copia para a área de transferência o link direto da publicação.
    if (action === "share") {
      // Monta uma URL permanente para a publicação sem reaproveitar a rota atual.
      const url = `${location.href.split("#")[0]}#/post/${target.dataset.id}`;
      try { await navigator.clipboard.writeText(url); notify("Link da publicação copiado.", "success"); }
      catch { notify("Não foi possível copiar. Compartilhe a URL desta página.", "error"); }
    }
    // Abre opções de edição e exclusão apenas para a publicação da própria conta.
    if (action === "post-menu") {
      // Recupera o post associado ao botão de opções.
      const post = db.posts.find(item => item.id === target.dataset.id);
      // Só permite abrir as opções se o post existir e pertencer à conta atual.
      if (!post || post.userId !== user.id) return;
      // Abre o formulário com texto atual e adiciona a ação de excluir.
      openModal("Editar publicação", `<form id="post-edit-form"><div class="field"><label>Texto</label><textarea name="text" maxlength="3000">${esc(post.text)}</textarea></div></form><button class="button danger" style="margin-top:8px" data-action="post-delete-modal" data-id="${post.id}">Excluir publicação</button>`, "Salvar");
      // Marca o botão principal do modal para que o manipulador salve a publicação.
      modalRoot.querySelector('[data-action="modal-submit"]').dataset.submit = "post-edit";
    }
    // Permite excluir comentário somente à conta que o escreveu.
    if (action === "comment-delete") {
      // Recupera a publicação que contém o comentário selecionado.
      const post = db.posts.find(item => item.id === target.dataset.id);
      // Mantém os demais comentários e remove somente o comentário do usuário atual.
      if (post) { post.comments = post.comments.filter(comment => comment.id !== target.dataset.comment || comment.userId !== user.id); if (saveDB()) render(); }
    }
    // Processa entrada em uma escola aberta ou mostra o fluxo de acesso à privada.
    if (action === "school-join") {
      // Procura a escola indicada pelo botão Entrar.
      const school = getSchool(target.dataset.id);
      // Ignora escola inexistente ou associação já realizada.
      if (!school || isMember(school)) return;
      // Entra diretamente em escola aberta; escolas privadas passam pela solicitação de senha.
      if (school.isPrivate === false) joinSchool(school);
      else schoolAccess(school, "ranking");
    }
    if (action === "subject-add") {
      const school = getSchool(target.dataset.id);
      if (!canAdmin(school)) return;
      const ranking = rankingConfigFor(school);
      const area = ranking.areas.find(item => item.id === target.dataset.area);
      if (!area) return;
      area.subjects.push({ id: id(), name: "Nova disciplina", max: 10 });
      school.ranking = ranking;
      if (saveDB()) render();
    }
    if (action === "subject-remove") {
      const school = getSchool(target.dataset.id);
      if (!canAdmin(school) || !confirm("Remover esta disciplina do ranking? As notas já registradas serão mantidas, mas não entrarão mais no cálculo.")) return;
      const ranking = rankingConfigFor(school);
      const area = ranking.areas.find(item => item.id === target.dataset.area);
      if (!area) return;
      area.subjects = area.subjects.filter(subject => subject.id !== target.dataset.subject);
      school.ranking = ranking;
      Object.keys(school.gradeStatuses || {}).forEach(userId => {
        delete school.gradeStatuses[userId][target.dataset.subject];
        if (!Object.keys(school.gradeStatuses[userId]).length) delete school.gradeStatuses[userId];
      });
      if (saveDB()) render();
    }
    if (action === "invite-create") {
      const school = getSchool(target.dataset.school);
      if (!canAdmin(school)) return;
      try {
        const now = new Date();
        const invite = SHEETS_MODE
          ? await runSheetsMethod("createRoomInvite", localStorage.getItem(SHEETS_SESSION_KEY), user.id, school.id)
          : {
              id: id(),
              token: id() + id(),
              createdAt: now.toISOString(),
              expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
              usedAt: "",
              usedBy: "",
              revokedAt: ""
            };
        school.invites ||= [];
        school.invites.push({
          id: invite.id,
          token: invite.token,
          createdAt: invite.createdAt,
          expiresAt: invite.expiresAt,
          usedAt: invite.usedAt || "",
          usedBy: invite.usedBy || "",
          revokedAt: invite.revokedAt || ""
        });
        if (!SHEETS_MODE && !saveDB()) {
          school.invites.pop();
          return;
        }
        const inviteUrl = `${location.href.split("#")[0]}#/invite/${encodeURIComponent(invite.token)}`;
        openModal("Convite criado", `<p class="muted">Compartilhe este link com um aluno. Ele é de uso único, expira em 24 horas e leva à solicitação de aprovação.</p><div class="field"><label for="room-invite-link">Link do convite</label><input id="room-invite-link" type="text" readonly value="${esc(inviteUrl)}"></div><p class="muted small">A entrada na sala só será concluída após aprovação de um administrador.</p>`, "Copiar link");
        modalRoot.querySelector('[data-action="modal-submit"]').dataset.submit = "invite-copy";
      } catch (error) {
        console.error("Não foi possível criar o convite.", error);
        notify(error.message || "Não foi possível criar o convite.", "error");
      }
    }
    if (action === "invite-revoke") {
      const school = getSchool(target.dataset.school);
      const invite = school && (school.invites || []).find(item => item.id === target.dataset.id);
      if (!canAdmin(school) || !invite || invite.usedAt || invite.revokedAt ||
          !confirm("Revogar este convite? O link deixará de funcionar.")) return;
      try {
        if (SHEETS_MODE) {
          await runSheetsMethod("revokeRoomInvite", localStorage.getItem(SHEETS_SESSION_KEY), user.id, school.id, invite.id);
          invite.revokedAt = new Date().toISOString();
        } else {
          invite.revokedAt = new Date().toISOString();
          if (!saveDB()) { invite.revokedAt = ""; return; }
        }
        notify("Convite revogado.", "success");
        render();
      } catch (error) {
        console.error("Não foi possível revogar o convite.", error);
        notify(error.message || "Não foi possível revogar o convite.", "error");
      }
    }
    if (action === "member-edit") {
      const school = getSchool(target.dataset.school);
      const member = db.users.find(item => item.id === target.dataset.id);
      if (!canAdmin(school) || !member || !(school.memberIds || []).includes(member.id) || member.accountType === "chief-admin") return;
      const canChangeAccountType = isChiefAdmin(user);
      const accountTypeField = canChangeAccountType
        ? `<div class="field"><label>Tipo de conta</label><select name="accountType" ${member.accountType !== "admin" ? "disabled" : ""}><option value="user" ${member.accountType !== "admin" ? "selected" : ""}>Usuário</option>${member.accountType === "admin" ? `<option value="admin" selected>Administrador</option>` : ""}</select><p class="muted small">${member.accountType === "admin" ? "Rebaixar para usuário remove o acesso administrativo em todas as salas. Para promover uma conta, use o cadastro administrativo." : "A promoção de conta deve ser feita pelo cadastro administrativo, com senha contendo UOU."}</p></div>`
        : `<p class="muted small">Somente JOHN pode alterar o tipo global de conta.</p>`;
      openModal("Editar configuração do membro", `<form id="member-edit-form" data-form="member-edit" data-school="${esc(school.id)}" data-member="${esc(member.id)}"><div class="form-grid"><div class="field"><label>Nome</label><input name="name" maxlength="70" required value="${esc(member.name)}"></div><div class="field"><label>Usuário</label><input name="username" maxlength="24" pattern="[A-Za-z0-9_]+( [A-Za-z0-9_]+)*" required value="${esc(member.username)}"><small class="muted">Letras, números, _ e espaços entre palavras</small></div><div class="field"><label>E-mail</label><input name="email" type="email" maxlength="254" value="${esc(SHEETS_MODE ? "" : member.email || "")}" placeholder="${SHEETS_MODE ? "Deixe vazio para manter o atual" : ""}"></div><div class="field"><label>Biografia</label><textarea name="bio" maxlength="240">${esc(member.bio || "")}</textarea></div></div><label class="row settings-toggle"><input type="checkbox" name="hideRankingIdentity" ${member.hideRankingIdentity === true ? "checked" : ""}> Ocultar nome e colocação do membro no ranking a partir do 4º lugar</label>${accountTypeField}</form>`, "Salvar alterações");
      modalRoot.querySelector('[data-action="modal-submit"]').dataset.submit = "member-edit";
    }
    if (action === "member-admin-revoke") {
      const school = getSchool(target.dataset.school), adminId = target.dataset.id;
      const adminAccount = db.users.find(item => item.id === adminId);
      if (!canAdmin(school) || !adminAccount || adminId === user.id ||
          !confirm(`Retirar ${adminAccount.name} da sala e remover seus dados de notas?`)) return;
      school.adminIds = (school.adminIds || []).filter(idValue => idValue !== adminId);
      school.memberIds = (school.memberIds || []).filter(idValue => idValue !== adminId);
      if (school.grades) delete school.grades[adminId];
      if (school.gradeStatuses) delete school.gradeStatuses[adminId];
      if (school.periodGrades) delete school.periodGrades[adminId];
      if (school.recoveryGrades) delete school.recoveryGrades[adminId];
      adminAccount.adminIds = (adminAccount.adminIds || []).filter(schoolIdValue => schoolIdValue !== school.id);
      if (saveDB()) { notify("Acesso administrativo retirado.", "success"); render(); }
    }
    // Remove um membro da escola após validar permissão e confirmação.
    if (action === "member-remove") {
      // Lê a escola e o identificador do membro que será removido.
      const school = getSchool(target.dataset.school), memberId = target.dataset.id;
      // Bloqueia não administradores, autoexclusão e cancelamentos da confirmação.
      const member = db.users.find(item => item.id === memberId);
      if (!canAdmin(school) || !member || memberId === user.id ||
          !confirm(`Retirar ${member.name} da sala? As notas e situações de prova desta sala também serão apagadas.`)) return;
      // Reconstrói a lista de membros sem a conta selecionada.
      school.memberIds = school.memberIds.filter(idValue => idValue !== memberId);
      school.adminIds = (school.adminIds || []).filter(idValue => idValue !== memberId);
      school.pendingIds = (school.pendingIds || []).filter(idValue => idValue !== memberId);
      if (school.grades) delete school.grades[memberId];
      if (school.gradeStatuses) delete school.gradeStatuses[memberId];
      if (school.periodGrades) delete school.periodGrades[memberId];
      if (school.recoveryGrades) delete school.recoveryGrades[memberId];
      member.adminIds = (member.adminIds || []).filter(idValue => idValue !== school.id);
      // Salva a associação atualizada e redesenha a lista de membros.
      if (saveDB()) { notify("Membro retirado da sala.", "success"); render(); }
    }
    // Aprova a solicitação de entrada e adiciona o usuário como membro da escola.
    if (action === "member-approve") {
      // Lê a escola e o identificador da solicitação a aprovar.
      const school = getSchool(target.dataset.school), memberId = target.dataset.id;
      // Confirma que a conta atual administra a escola.
      if (!canAdmin(school)) return;
      // Remove o pedido da fila de pendências.
      school.pendingIds = school.pendingIds.filter(idValue => idValue !== memberId);
      // Adiciona à lista de membros apenas se ainda não estiver presente.
      if (!school.memberIds.includes(memberId)) school.memberIds.push(memberId);
      // Salva e atualiza a área administrativa.
      if (saveDB()) render();
    }
    // Exclui o evento selecionado após confirmação do administrador.
    if (action === "event-delete") {
      // Procura a escola para verificar a permissão de exclusão.
      const school = getSchool(target.dataset.school);
      // Exclui o evento somente se a conta for administradora e confirmar a ação.
      if (canAdmin(school) && confirm("Excluir este evento?")) { school.events = school.events.filter(item => item.id !== target.dataset.id); if (saveDB()) render(); }
    }
    // Abre um formulário modal preenchido para editar o evento selecionado.
    if (action === "event-edit") {
      // Localiza escola e evento selecionados para preencher o formulário de edição.
      const school = getSchool(target.dataset.school), eventItem = school?.events.find(item => item.id === target.dataset.id);
      // Impede edição para não administradores ou quando o evento não existe.
      if (!canAdmin(school) || !eventItem) return;
      // Preenche o modal com os dados do evento e prepara a ação de salvamento.
      openModal("Editar evento", `<form id="event-edit-form" data-form="event-update" data-id="${school.id}" data-event="${eventItem.id}"><div class="field"><label>Título</label><input name="title" required maxlength="100" value="${esc(eventItem.title)}"></div><div class="field"><label>Data</label><input name="date" type="date" required value="${esc(eventItem.date)}"></div><div class="field"><label>Horário</label><input name="time" type="time" value="${esc(eventItem.time || "")}"></div><div class="field"><label>Local ou formato</label><input name="location" maxlength="120" value="${esc(eventItem.location || "")}"></div><div class="field"><label>Descrição</label><textarea name="description" maxlength="800">${esc(eventItem.description || "")}</textarea></div></form>`, "Salvar");
      // Informa ao botão principal que deve processar a edição do evento.
      modalRoot.querySelector('[data-action="modal-submit"]').dataset.submit = "event-update";
    }
    // Exclui o arquivo selecionado quando a conta tem permissão administrativa.
    if (action === "file-delete") {
      // Recupera a escola que contém o arquivo.
      const school = getSchool(target.dataset.school);
      // Remove o arquivo somente para administrador e após confirmação.
      if (canAdmin(school) && confirm("Excluir este arquivo?")) { school.files = school.files.filter(item => item.id !== target.dataset.id); if (saveDB()) render(); }
    }
    // Solicita uma nova categoria para o arquivo e salva a edição feita pelo administrador.
    if (action === "file-edit") {
      // Procura a escola e o arquivo selecionados para edição.
      const school = getSchool(target.dataset.school), file = school?.files.find(item => item.id === target.dataset.id);
      // Interrompe se faltar permissão ou se o arquivo já tiver sido removido.
      if (!canAdmin(school) || !file) return;
      // Abre uma caixa de texto com a categoria atual para edição.
      const category = prompt("Categoria do arquivo:", file.category || "");
      // Não altera os dados se a pessoa cancelar a caixa de texto.
      if (category === null) return;
      // Remove espaços externos e limita o tamanho da categoria salva.
      file.category = category.trim().slice(0, 50);
      // Persiste a categoria e atualiza a listagem.
      if (saveDB()) render();
    }
    // Registra uma denúncia associada à publicação e à conta que a enviou.
    if (action === "report") {
      // Solicita uma justificativa antes de registrar a denúncia.
      const reason = prompt("Descreva brevemente o motivo da denúncia:");
      // Descarta denúncias canceladas ou preenchidas somente com espaços.
      if (!reason?.trim()) return;
      // Localiza a publicação que será reportada.
      const post = db.posts.find(item => item.id === target.dataset.id);
      // Interrompe se a publicação tiver sido removida.
      if (!post) return;
      // Registra motivo, autor da denúncia, publicação, escola e data.
      db.reports.push({ id: id(), postId: post.id, schoolId: post.schoolId, reason: reason.trim(), reporterId: user.id, createdAt: new Date().toISOString() });
      // Salva e confirma o registro da denúncia.
      if (saveDB()) notify("Denúncia registrada neste navegador.", "success");
    }
    // Remove a denúncia da lista após sua análise administrativa.
    if (action === "report-resolve") {
      // Remove da coleção a denúncia marcada como analisada.
      db.reports = db.reports.filter(report => report.id !== target.dataset.id);
      // Persiste a conclusão e redesenha a lista de denúncias.
      if (saveDB()) render();
    }
    if (action === "help-tab") {
      helpTab = target.dataset.tab === "announcements" ? "announcements" : "guides";
      render();
      return;
    }
    if (action === "announcement-delete") {
      if (!canManageAnnouncements()) return notify("Apenas administradores de escolas podem remover avisos.", "error");
      if (!confirm("Remover este aviso?")) return;
      try {
        if (SHEETS_MODE) {
          await runSheetsMethod("deleteAnnouncement", localStorage.getItem(SHEETS_SESSION_KEY), user.id, target.dataset.id);
        }
        db.announcements = (db.announcements || []).filter(announcement => announcement.id !== target.dataset.id);
        if (SHEETS_MODE || saveDB()) render();
      } catch (error) {
        console.error("Não foi possível remover o aviso.", error);
        notify(error.message || "Não foi possível remover o aviso.", "error");
      }
      return;
    }
    // Alterna a aba atual do perfil e redesenha seu conteúdo.
    if (action === "profile-tab") { profileTab = target.dataset.tab; render(); }
    // Abre o formulário modal para editar nome e biografia do perfil.
    if (action === "profile-edit") {
      // Preenche o modal com as informações atuais da conta.
      openModal("Editar perfil", `<form id="profile-form"><div class="field"><label>Nome</label><input name="name" maxlength="70" required value="${esc(user.name)}"></div><div class="field"><label>Sobre você</label><textarea name="bio" maxlength="240">${esc(user.bio || "")}</textarea></div><label class="row settings-toggle"><input type="checkbox" name="hideRankingIdentity" ${user.hideRankingIdentity === true ? "checked" : ""}> Ocultar meu nome e minha colocação no ranking a partir do 4º lugar</label><p class="muted small">A configuração vale para as listas de ranking da escola; sua opção não oculta quem estiver entre os três primeiros.</p></form>`, "Salvar");
      // Configura o botão de confirmação para salvar dados do perfil.
      document.querySelector('[data-action="modal-submit"]').dataset.submit = "profile";
    }
    // Abre o conteúdo de um story em uma janela modal.
    if (action === "story-open") {
      // Procura o story selecionado na lista local.
      const story = db.stories.find(item => item.id === target.dataset.id);
      // Encerra sem abrir modal quando o story não existe.
      if (!story) return;
      // Prepara a mídia adequada conforme o tipo de anexo armazenado.
      const media = story.attachment?.type.startsWith("image/") ? `<img class="post-media" src="${story.attachment.data}" alt="">` : story.attachment?.type.startsWith("video/") ? `<video class="post-media" controls autoplay src="${story.attachment.data}"></video>` : "";
      // Exibe texto, mídia e data de publicação do story em uma janela.
      openModal(memberName(story.userId), `<p>${esc(story.text)}</p>${media}<p class="muted small">${dateLabel(story.createdAt)}</p>`);
    }
  }
  // Atualiza as buscas globais de alunos e as buscas locais de salas.
  function onInput(event) {
    // Guarda o campo que disparou a digitação para identificar o filtro solicitado.
    const target = event.target;
    if (target.dataset.action === "global-search") {
      studentSearch = target.value;
      studentSearchOpen = true;
      const dropdown = document.getElementById("global-search-results");
      if (dropdown) dropdown.innerHTML = globalStudentSearchResults(studentSearch);
      const pageContent = document.getElementById("student-search-content");
      if (pageContent) {
        const view = studentSearchPageView(studentSearch);
        const summary = document.getElementById("student-search-summary");
        if (summary) summary.textContent = view.summary;
        pageContent.innerHTML = view.content;
      }
      return;
    }
    if (target.dataset.action === "school-search") {
      schoolSearch = target.value;
      const cursor = target.selectionStart;
      renderSchools();
      const newSearch = document.getElementById("school-search");
      newSearch?.focus(); newSearch?.setSelectionRange(cursor, cursor);
    }
  }
  function onKeydown(event) {
    const target = event.target;
    if (target.dataset.action !== "global-search") return;
    if (event.key === "Escape") {
      studentSearchOpen = false;
      const dropdown = document.getElementById("global-search-results");
      if (dropdown) dropdown.innerHTML = "";
      return;
    }
    if (event.key === "Enter" && studentSearch.trim().length >= 2) {
      event.preventDefault();
      studentSearchOpen = false;
      setRoute("/students");
      render();
    }
  }
  // Trata alterações em seletores e campos de arquivo da interface.
  async function onChange(event) {
    // Guarda o seletor ou campo de arquivo que acabou de mudar.
    const target = event.target;
    if (target.classList.contains("grade-input") && target.value !== "") {
      const score = Number(target.value);
      if (!Number.isFinite(score) || score < 0 || score > 10) {
        notify("Aviso: a nota deve estar entre 0 e 10.", "warning");
      }
    }
    if (["scaleMax", "subjectMax"].includes(target.name) && target.value !== "") {
      const maximum = Number(target.value);
      if (!Number.isFinite(maximum) || maximum < 0 || maximum > 10) {
        notify("Aviso: o valor deve estar entre 0 e 10.", "warning");
      }
    }
    if (target.dataset.action === "ranking-area-select") {
      const school = getSchool(target.dataset.school);
      const area = rankingConfigFor(school).areas.find(item => item.id === target.value);
      const firstSubject = area?.subjects?.[0];
      if (firstSubject) return setRoute(`/admin/${target.dataset.school}/${target.dataset.panel}/${encodeURIComponent(firstSubject.id)}`);
      return;
    }
    if (target.dataset.action === "ranking-subject-select") {
      return setRoute(`/admin/${target.dataset.school}/${target.dataset.panel}/${encodeURIComponent(target.value)}`);
    }
    // Abre a visão geral da escola selecionada no painel administrativo.
    if (target.dataset.action === "admin-school") return setRoute(`/admin/${target.value}/overview`);
    // Mostra ou oculta o campo de senha conforme a escola esteja privada ou aberta.
    if (target.dataset.action === "school-privacy") {
      // Encontra os elementos do campo de senha que dependem da privacidade escolhida.
      const password = document.getElementById("school-password");
      const field = document.getElementById("school-password-field");
      // Exige e mostra senha para escolas privadas; oculta e torna opcional para escolas abertas.
      if (password && field) { password.required = target.value !== "open"; field.hidden = target.value === "open"; }
    }
    // Lê e salva a nova imagem de avatar selecionada no perfil.
    if (target.dataset.action === "avatar-upload" && target.files[0]) {
      try {
        // Converte a foto escolhida e atualiza a imagem da conta conectada.
        currentUser().avatar = await fileToData(target.files[0]);
        // Salva a foto e redesenha o perfil quando a gravação tem sucesso.
        if (saveDB()) render();
      } catch (error) { notify(error.message, "error"); }
    }
  }
  // Intercepta o envio de formulários e delega o processamento ao manipulador central.
  function onSubmit(event) {
    const form = event.target.closest("form[data-form]");
    // Ignora envios que não pertencem a formulários reconhecidos pela aplicação.
    if (!form) return;
    // Evita recarregar a página e mantém a navegação controlada pelo JavaScript.
    event.preventDefault();
    handleSubmit(form);
  }
  // Centraliza cliques dentro do modal para confirmar, cancelar, salvar ou excluir conteúdo.
  modalRoot.addEventListener("click", event => {
    // Trata a exclusão de publicação solicitada dentro do modal de edição.
    if (event.target.closest('[data-action="post-delete-modal"]')) {
      // Lê no botão o identificador da publicação que deve ser excluída.
      const postId = event.target.closest('[data-action="post-delete-modal"]').dataset.id;
      // Só remove os dados após confirmação explícita da pessoa.
      if (confirm("Excluir esta publicação? Esta ação não pode ser desfeita.")) {
        // Cria uma lista sem a publicação escolhida.
        db.posts = db.posts.filter(post => post.id !== postId);
        // Fecha o modal e salva/redesenha se a exclusão foi persistida.
        closeModal(); if (saveDB()) render();
      }
      return;
    }
    // Encaminha o botão principal do modal para salvar o formulário correto.
    if (event.target.closest('[data-action="modal-submit"]')) {
      // Identifica qual formulário ou operação o botão do modal deve confirmar.
      const action = event.target.closest("[data-action]").dataset.submit;
      if (action === "invite-copy") {
        const input = document.getElementById("room-invite-link");
        input.focus();
        input.select();
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(input.value)
            .then(() => notify("Link do convite copiado.", "success"))
            .catch(() => notify("Link selecionado. Copie-o para compartilhar.", "error"));
        } else {
          notify("Link selecionado. Copie-o para compartilhar.", "error");
        }
      } else if (action === "student-room-add") {
        const form = document.getElementById("student-room-add-form");
        if (form && form.reportValidity()) handleSubmit(form);
      } else if (action === "member-edit") {
        const form = document.getElementById("member-edit-form");
        if (form && form.reportValidity()) handleSubmit(form);
      // Salva as alterações de nome e biografia do perfil.
      } else if (action === "profile") {
        // Lê o nome e a biografia preenchidos no formulário de perfil.
        const fields = Object.fromEntries(new FormData(document.getElementById("profile-form")).entries());
        // Atualiza os dados textuais da conta conectada.
        const user = currentUser();
        if (isChiefAdmin(user) && fields.name.trim().toUpperCase() !== "JOHN") return notify("O nome do administrador chefe deve permanecer JOHN.", "error");
        user.name = isChiefAdmin(user) ? "JOHN" : fields.name.trim(); user.bio = fields.bio.trim();
        user.hideRankingIdentity = fields.hideRankingIdentity === "on";
        // Fecha o formulário e salva/redesenha os dados atualizados.
        closeModal(); if (saveDB()) render();
      // Atualiza o texto da publicação se ela ainda pertencer à conta atual.
      } else if (action === "post-edit") {
        // Recupera o formulário e procura a publicação associada ao botão de exclusão do modal.
        const form = document.getElementById("post-edit-form");
        const post = db.posts.find(item => item.id === modalRoot.querySelector('[data-action="post-delete-modal"]')?.dataset.id);
        // Aplica o texto novo somente se a publicação ainda pertencer à conta conectada.
        if (post?.userId === currentUser().id) post.text = new FormData(form).get("text").trim();
        // Fecha o modal e persiste a edição.
        closeModal(); if (saveDB()) render();
      // Valida os campos e envia o formulário de edição de evento.
      } else if (action === "event-update") {
        // Localiza o formulário de evento que está aberto no modal.
        const form = document.getElementById("event-edit-form");
        // Usa a validação nativa dos campos obrigatórios antes de salvar.
        if (form.reportValidity()) handleSubmit(form);
      // Também permite confirmar publicação se esse formulário estiver aberto no modal.
      } else if (document.getElementById("post-form")) handlePostCreate();
      // Ou processa o story quando seu formulário estiver aberto no modal.
      else if (document.getElementById("story-form")) handleStorySubmit();
      // Evita que o mesmo clique continue sendo tratado como outro controle do modal.
      return;
    }
    // Fecha o modal ao clicar em cancelar, fechar ou fora do cartão.
    if (event.target.closest('[data-action="modal-close"]') || event.target.classList.contains("modal-backdrop")) closeModal();
  });
  // Registra o manipulador de cliques para os controles da aplicação.
  root.addEventListener("click", onClick);
  // Registra o manipulador de digitação para as buscas.
  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKeydown);
  // Registra o manipulador de alteração para seletores e arquivos.
  root.addEventListener("change", onChange);
  // Registra o manipulador de envio dos formulários.
  root.addEventListener("submit", onSubmit);
  // Atualiza a tela sempre que a rota hash da URL mudar.
  window.addEventListener("hashchange", render);
  // Abre a tela de login na primeira visita ou renderiza a rota já presente na URL.
  if (!location.hash) location.hash = "#/login";
  if (SHEETS_MODE) initializeSheetsMode();
  else render();
})();
