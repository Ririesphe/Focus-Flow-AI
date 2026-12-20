import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowDownRight, ArrowUpRight, Bell, CalendarDays, Check,
  CheckCircle2, ChevronDown, Circle, Clock3, FileText, Filter, LayoutDashboard,
  ListTodo, LoaderCircle, Menu, MoreHorizontal, Plus, Search, Sparkles,
  Target, Trash2, X, Zap,
} from 'lucide-react';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const todayISO = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const dateLabel = (value) => {
  if (!value) return 'No date set';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short' }).format(date);
};
const shortDate = new Intl.DateTimeFormat('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
  } catch {
    throw new Error('Cannot reach the FocusFlow server. Make sure the Flask backend is running.');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || body.message || 'Something went wrong. Please try again.');
  return body;
}

function App() {
  const [tasks, setTasks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [health, setHealth] = useState({ ai_configured: false });
  const [activeNav, setActiveNav] = useState('overview');
  const [activeFilter, setActiveFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [analysing, setAnalysing] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [toast, setToast] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [mobileSidebar, setMobileSidebar] = useState(false);

  const refresh = useCallback(async () => {
    const [taskData, noteData, healthData] = await Promise.all([
      api('/tasks'), api('/notes'), api('/health'),
    ]);
    setTasks(taskData);
    setNotes(noteData);
    setHealth(healthData);
  }, []);

  useEffect(() => {
    refresh().catch((error) => setErrorMessage(error.message));
  }, [refresh]);

  const notify = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2800);
  };

  const stats = useMemo(() => {
    const active = tasks.filter((task) => task.status !== 'done');
    const today = todayISO();
    return {
      total: active.length,
      dueToday: active.filter((task) => task.due_date === today).length,
      overdue: active.filter((task) => task.due_date && task.due_date < today).length,
      completed: tasks.filter((task) => task.status === 'done').length,
    };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const today = todayISO();
    const query = search.trim().toLowerCase();
    return tasks.filter((task) => {
      const matchesSearch = !query || [task.title, task.owner, task.project, task.note_title]
        .some((value) => (value || '').toLowerCase().includes(query));
      if (!matchesSearch) return false;
      if (activeFilter === 'today') return task.status !== 'done' && task.due_date === today;
      if (activeFilter === 'upcoming') return task.status !== 'done' && task.due_date > today;
      if (activeFilter === 'overdue') return task.status !== 'done' && task.due_date && task.due_date < today;
      if (activeFilter === 'completed') return task.status === 'done';
      return true;
    });
  }, [tasks, activeFilter, search]);

  const handleAnalyse = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setAnalysing(true);
    setAnalysis(null);
    try {
      const result = await api('/analyze', { method: 'POST', body: JSON.stringify({ content: noteContent }) });
      setAnalysis({ ...result, tasks: result.tasks.map((task) => ({ ...task, selected: true })) });
      if (!noteTitle.trim()) setNoteTitle('Notes · ' + new Date().toLocaleDateString('en-ZA'));
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setAnalysing(false);
    }
  };

  const updatePreviewTask = (index, field, value) => {
    setAnalysis((current) => ({
      ...current,
      tasks: current.tasks.map((task, taskIndex) => taskIndex === index ? { ...task, [field]: value } : task),
    }));
  };

  const saveNote = async () => {
    if (!analysis) return;
    setSavingNote(true);
    setErrorMessage('');
    try {
      await api('/notes', {
        method: 'POST',
        body: JSON.stringify({
          title: noteTitle.trim() || 'Untitled note',
          content: noteContent,
          summary: analysis.summary,
          tasks: analysis.tasks.filter((task) => task.selected),
        }),
      });
      setNoteContent('');
      setNoteTitle('');
      setAnalysis(null);
      await refresh();
      notify('Note and selected actions saved to your workspace.');
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setSavingNote(false);
    }
  };

  const toggleTask = async (task) => {
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status: nextStatus } : item));
    try {
      await api(`/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
    } catch (error) {
      await refresh();
      setErrorMessage(error.message);
    }
  };

  const saveTask = async (payload) => {
    try {
      if (editingTask) {
        await api(`/tasks/${editingTask.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        notify('Task updated.');
      } else {
        await api('/tasks', { method: 'POST', body: JSON.stringify(payload) });
        notify('Task added to your workspace.');
      }
      setModalOpen(false);
      setEditingTask(null);
      await refresh();
    } catch (error) {
      setErrorMessage(error.message);
      throw error;
    }
  };

  const deleteTask = async (task) => {
    if (!window.confirm(`Delete “${task.title}”?`)) return;
    try {
      await api(`/tasks/${task.id}`, { method: 'DELETE' });
      setTasks((current) => current.filter((item) => item.id !== task.id));
      notify('Task deleted.');
    } catch (error) {
      setErrorMessage(error.message);
    }
  };

  const openNewTask = () => { setEditingTask(null); setModalOpen(true); };
  const openEditTask = (task) => { setEditingTask(task); setModalOpen(true); };
  const selectNav = (nav) => { setActiveNav(nav); setMobileSidebar(false); };

  return (
    <div className="app-shell">
      {mobileSidebar && <button className="mobile-backdrop" aria-label="Close menu" onClick={() => setMobileSidebar(false)} />}
      <aside className={`sidebar ${mobileSidebar ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><Sparkles size={20} strokeWidth={2.4} /></div>
          <div><div className="brand-name">focusflow<span>.</span></div><div className="brand-caption">PERSONAL WORKSPACE</div></div>
          <button className="icon-button sidebar-close" onClick={() => setMobileSidebar(false)} aria-label="Close menu"><X size={18} /></button>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">S</div>
          <div className="workspace-copy"><strong>My workspace</strong><span>Personal</span></div>
          <ChevronDown size={15} className="muted-icon" />
        </div>

        <div className="nav-section-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <button className={activeNav === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => selectNav('overview')}><LayoutDashboard size={17} /> Overview</button>
          <button className={activeNav === 'tasks' ? 'nav-item active' : 'nav-item'} onClick={() => selectNav('tasks')}><ListTodo size={17} /> My tasks <span className="nav-count">{stats.total}</span></button>
          <button className={activeNav === 'notes' ? 'nav-item active' : 'nav-item'} onClick={() => selectNav('notes')}><FileText size={17} /> Notes <span className="nav-count">{notes.length}</span></button>
        </nav>

        <div className="nav-section-label projects-label">QUICK FILTERS</div>
        <nav className="side-nav">
          <button className="nav-item" onClick={() => { setActiveNav('tasks'); setActiveFilter('today'); }}><CalendarDays size={17} /> Due today <span className="nav-dot dot-blue" /></button>
          <button className="nav-item" onClick={() => { setActiveNav('tasks'); setActiveFilter('overdue'); }}><AlertCircle size={17} /> Overdue <span className="nav-dot dot-orange" /></button>
          <button className="nav-item" onClick={() => { setActiveNav('tasks'); setActiveFilter('completed'); }}><CheckCircle2 size={17} /> Completed</button>
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-tip"><div className="tip-icon"><Zap size={15} fill="currentColor" /></div><strong>Make space for focus.</strong><p>Turn scattered thoughts into clear next steps.</p><button onClick={() => { selectNav('overview'); document.getElementById('capture-notes')?.scrollIntoView({ behavior: 'smooth' }); }}>Add a note <ArrowUpRight size={13} /></button></div>
          <div className="profile-row"><div className="profile-avatar">SM</div><div className="profile-copy"><strong>Siphelele</strong><span>Personal account</span></div><MoreHorizontal size={18} className="muted-icon" /></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-button" onClick={() => setMobileSidebar(true)} aria-label="Open menu"><Menu size={20} /></button><div className="breadcrumb">Workspace <span>/</span> <strong>{activeNav === 'overview' ? 'Overview' : activeNav === 'tasks' ? 'My tasks' : 'Notes'}</strong></div></div>
          <div className="topbar-right"><div className="date-chip"><CalendarDays size={15} /> {shortDate}</div><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button><div className="top-avatar">SM</div></div>
        </header>

        <div className="page-wrap">
          <section className="welcome-row">
            <div><div className="eyebrow"><span className="eyebrow-line" /> YOUR PERSONAL COMMAND CENTRE</div><h1>{activeNav === 'overview' ? 'Make today count.' : activeNav === 'tasks' ? 'Your tasks.' : 'Your notes.'}</h1><p>{activeNav === 'overview' ? 'A little more clarity. A lot more momentum.' : activeNav === 'tasks' ? 'Everything you need to move forward, in one place.' : 'Your notes, summaries and decisions in one place.'}</p></div>
            <button className="primary-button new-task-button" onClick={openNewTask}><Plus size={17} /> New task</button>
          </section>

          {errorMessage && <div className="alert alert-error"><AlertCircle size={17} /><span>{errorMessage}</span><button onClick={() => setErrorMessage('')} aria-label="Dismiss"><X size={16} /></button></div>}
          {!health.ai_configured && <div className="setup-banner"><div className="setup-icon"><Sparkles size={17} /></div><div><strong>Connect your AI to unlock note intelligence</strong><p>Add your Gemini API key to <code>backend/.env</code>. Your key stays on the server.</p></div><a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Get an API key <ArrowUpRight size={14} /></a></div>}

          {activeNav === 'overview' && <section className="stats-grid">
            <StatCard label="Open actions" value={stats.total} hint="Across all your notes" icon={<Target size={18} />} tint="purple" />
            <StatCard label="Due today" value={stats.dueToday} hint="Keep these moving" icon={<CalendarDays size={18} />} tint="blue" />
            <StatCard label="Overdue" value={stats.overdue} hint="Needs your attention" icon={<Clock3 size={18} />} tint="orange" trend={stats.overdue > 0 ? 'Review now' : 'All clear'} />
            <StatCard label="Completed" value={stats.completed} hint="Progress you've made" icon={<CheckCircle2 size={18} />} tint="green" />
          </section>}

          {activeNav === 'overview' && <section className="content-grid">
            <div className="capture-column" id="capture-notes">
              <div className="section-heading"><div><span className="section-kicker">AI NOTE INTELLIGENCE</span><h2>Turn notes into action</h2><p>Drop in the messy bits. FocusFlow will find the next steps.</p></div><div className="ai-orb"><Sparkles size={18} /></div></div>
              <form className="capture-card" onSubmit={handleAnalyse}>
                <div className="capture-card-top"><div className="input-type"><span className="input-type-icon"><FileText size={15} /></span> New note</div><span className="secure-label"><span /> PRIVATE WORKSPACE</span></div>
                <input className="note-title-input" value={noteTitle} onChange={(event) => setNoteTitle(event.target.value)} placeholder="Give your note a title..." maxLength={140} />
                <textarea className="note-textarea" value={noteContent} onChange={(event) => setNoteContent(event.target.value)} placeholder={'Paste meeting notes, a voice-note transcript, or a brain dump...\n\nFor example:\nThe team agreed to review the new onboarding flow. Thando will share the updated screens by 23 December. I need to test the sign-up journey before the client check-in.'} maxLength={20000} required />
                <div className="capture-footer"><span>{noteContent.length.toLocaleString()} / 20,000 characters</span><button className="analyse-button" type="submit" disabled={analysing || noteContent.trim().length < 15}>{analysing ? <><LoaderCircle size={16} className="spin" /> Thinking...</> : <><Sparkles size={16} /> Analyse notes</>}</button></div>
              </form>

              {analysis && <div className="analysis-card">
                <div className="analysis-heading"><div><span className="section-kicker">AI ANALYSIS</span><h3>Here's what matters</h3></div><button className="icon-button" onClick={() => setAnalysis(null)} aria-label="Discard analysis"><X size={17} /></button></div>
                <div className="summary-box"><div className="summary-label"><Sparkles size={14} /> SUMMARY</div><p>{analysis.summary}</p>{analysis.key_points?.length > 0 && <ul>{analysis.key_points.map((point, index) => <li key={index}>{point}</li>)}</ul>}</div>
                <div className="preview-tasks-heading"><strong>Action items</strong><span>{analysis.tasks.length} found · review before saving</span></div>
                {analysis.tasks.length === 0 ? <div className="empty-preview">No clear action items were found. You can still save this note and its summary.</div> : <div className="preview-list">{analysis.tasks.map((task, index) => <div className={`preview-task ${task.selected ? '' : 'preview-unselected'}`} key={`${task.title}-${index}`}>
                  <label className="check-wrap"><input type="checkbox" checked={task.selected} onChange={(event) => updatePreviewTask(index, 'selected', event.target.checked)} /><span><Check size={12} /></span></label>
                  <div className="preview-task-main"><strong>{task.title}</strong>{task.source_excerpt && <small>“{task.source_excerpt}”</small>}<div className="preview-fields"><label>Owner<input value={task.owner} onChange={(event) => updatePreviewTask(index, 'owner', event.target.value)} placeholder="Unassigned" /></label><label>Due date<input type="date" value={task.due_date || ''} onChange={(event) => { updatePreviewTask(index, 'due_date', event.target.value); updatePreviewTask(index, 'date_note', ''); }} /></label></div>{task.date_note && !task.due_date && <div className="date-note"><AlertCircle size={12} /> {task.date_note}</div>}</div>
                  <span className={`priority-pill priority-${task.priority}`}>{task.priority}</span>
                </div>)}</div>}
                <div className="analysis-actions"><button className="text-button" onClick={() => setAnalysis(null)}>Discard</button><button className="primary-button" onClick={saveNote} disabled={savingNote}>{savingNote ? <><LoaderCircle size={15} className="spin" /> Saving...</> : <><Check size={16} /> Save note & selected tasks</>}</button></div>
              </div>}

              <div className="notes-mini-heading"><div><span className="section-kicker">YOUR MEMORY LANE</span><h3>Recent notes</h3></div><button className="subtle-link" onClick={() => selectNav('notes')}>View all <ArrowUpRight size={13} /></button></div>
              <div className="recent-notes-list">{notes.length === 0 ? <div className="empty-notes"><FileText size={18} /><span>Your saved notes will show up here.</span></div> : notes.slice(0, 3).map((note) => <button className="recent-note" key={note.id} onClick={() => selectNav('notes')}><div className="note-file-icon"><FileText size={16} /></div><div className="recent-note-copy"><strong>{note.title}</strong><span>{note.task_count} action {note.task_count === 1 ? 'item' : 'items'} · {dateLabel(note.created_at?.slice(0, 10))}</span></div><ChevronDown size={15} className="note-chevron" /></button>)}</div>
            </div>

            <div className="tasks-column" id="task-list">
              <div className="section-heading task-section-heading"><div><span className="section-kicker">STAY IN CONTROL</span><h2>Your action list</h2><p>One clear view of what needs your attention.</p></div><div className="task-heading-icon"><ListTodo size={19} /></div></div>
              <div className="task-panel">
                <div className="task-toolbar"><div className="filter-tabs">
                  {[['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['overdue', 'Overdue'], ['completed', 'Done']].map(([key, label]) => <button key={key} className={activeFilter === key ? 'filter-tab selected' : 'filter-tab'} onClick={() => setActiveFilter(key)}>{label}{key === 'all' && <span>{tasks.length}</span>}</button>)}
                </div><div className="task-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></div></div>
                <div className="task-list">{filteredTasks.length === 0 ? <div className="empty-task-state"><div className="empty-task-icon"><CheckCircle2 size={24} /></div><strong>{search ? 'No matching tasks' : activeFilter === 'overdue' ? 'Nothing overdue' : activeFilter === 'today' ? 'Your day is clear' : activeFilter === 'completed' ? 'No completed tasks yet' : 'Your action list is clear'}</strong><p>{search ? 'Try a different search term.' : 'Add a task or analyse a note to get your next steps here.'}</p>{!search && <button className="text-button" onClick={openNewTask}><Plus size={14} /> Add a task</button>}</div> : filteredTasks.map((task) => <TaskRow key={task.id} task={task} onToggle={toggleTask} onEdit={openEditTask} onDelete={deleteTask} />)}</div>
                {filteredTasks.length > 0 && <div className="task-panel-footer"><span>Showing {filteredTasks.length} of {tasks.length} actions</span><button onClick={() => { setActiveNav('tasks'); setActiveFilter('all'); }}>Open task manager <ArrowUpRight size={13} /></button></div>}
              </div>
              <div className="focus-card"><div className="focus-card-icon"><Zap size={17} fill="currentColor" /></div><div><strong>Small steps create momentum.</strong><p>Pick one important action and give it your full attention.</p></div><div className="focus-sparkle"><Sparkles size={27} /></div></div>
            </div>
          </section>}

          {activeNav === 'notes' && <section className="notes-page"><div className="notes-page-heading"><div><span className="section-kicker">YOUR PERSONAL KNOWLEDGE BASE</span><h2>Saved notes</h2><p>Every note you've organised with FocusFlow.</p></div><button className="primary-button" onClick={() => { selectNav('overview'); document.getElementById('capture-notes')?.scrollIntoView({ behavior: 'smooth' }); }}><Plus size={16} /> Add a note</button></div>{notes.length === 0 ? <div className="empty-notes-page"><FileText size={26} /><strong>No saved notes yet</strong><p>Analyse your first note to build your personal knowledge base.</p><button className="primary-button" onClick={() => selectNav('overview')}>Get started <ArrowUpRight size={14} /></button></div> : <div className="notes-grid">{notes.map((note) => <article className="saved-note-card" key={note.id}><div className="saved-note-top"><div className="note-file-icon"><FileText size={17} /></div><span>{dateLabel(note.created_at?.slice(0, 10))}</span></div><h3>{note.title}</h3><p>{note.summary}</p><div className="saved-note-bottom"><span><ListTodo size={14} /> {note.task_count} actions</span><button onClick={() => { setActiveNav('tasks'); setActiveFilter('all'); }}>View tasks <ArrowUpRight size={13} /></button></div></article>)}</div>}</section>}

          {activeNav === 'tasks' && <section className="tasks-page-extra"><div className="section-heading"><div><span className="section-kicker">YOUR WORK, IN FOCUS</span><h2>Manage every action</h2><p>Search, filter, update or complete your tasks.</p></div></div><div className="task-panel expanded-task-panel"><div className="task-toolbar"><div className="filter-tabs">{[['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['overdue', 'Overdue'], ['completed', 'Done']].map(([key, label]) => <button key={key} className={activeFilter === key ? 'filter-tab selected' : 'filter-tab'} onClick={() => setActiveFilter(key)}>{label}</button>)}</div><div className="task-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></div></div><div className="task-list">{filteredTasks.length === 0 ? <div className="empty-task-state"><strong>No tasks in this view</strong><p>Try another filter or add a task.</p><button className="text-button" onClick={openNewTask}><Plus size={14} /> Add a task</button></div> : filteredTasks.map((task) => <TaskRow key={task.id} task={task} onToggle={toggleTask} onEdit={openEditTask} onDelete={deleteTask} />)}</div></div></section>}

          <footer className="page-footer"><span>FOCUSFLOW AI <i>·</i> LESS NOISE, MORE MOMENTUM.</span><span>Built to help you think clearly.</span></footer>
        </div>
      </main>

      {modalOpen && <TaskModal task={editingTask} onClose={() => { setModalOpen(false); setEditingTask(null); }} onSave={saveTask} />}
      {toast && <div className="toast"><CheckCircle2 size={17} /> {toast}</div>}
    </div>
  );
}

function StatCard({ label, value, hint, icon, tint, trend }) {
  return <div className="stat-card"><div className={`stat-icon stat-${tint}`}>{icon}</div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-hint">{trend ? <span className={tint === 'orange' && value > 0 ? 'hint-warning' : 'hint-positive'}>{trend}</span> : hint}</div><div className={`stat-decoration decoration-${tint}`} /></div>;
}

function TaskRow({ task, onToggle, onEdit, onDelete }) {
  const isDone = task.status === 'done';
  const isOverdue = !isDone && task.due_date && task.due_date < todayISO();
  return <article className={`task-row ${isDone ? 'task-done' : ''}`}>
    <button className={`task-check ${isDone ? 'checked' : ''}`} onClick={() => onToggle(task)} aria-label={isDone ? 'Mark as not done' : 'Mark as done'}>{isDone && <Check size={13} />}</button>
    <div className="task-row-content"><div className="task-title-line"><strong>{task.title}</strong>{task.project && <span className="project-tag">{task.project}</span>}</div>{task.description && <p>{task.description}</p>}<div className="task-meta"><span className="task-owner"><span className="owner-avatar">{task.owner ? task.owner.trim().slice(0, 1).toUpperCase() : '?'}</span>{task.owner || 'Unassigned'}</span><span className={`task-due ${isOverdue ? 'overdue-due' : ''}`}><CalendarDays size={12} /> {task.due_date ? dateLabel(task.due_date) : task.date_note ? 'Date unclear' : 'No date'}</span>{task.note_title && <span className="task-source"><FileText size={12} /> {task.note_title}</span>}</div></div>
    <span className={`priority-pill priority-${task.priority}`}>{task.priority}</span>
    <div className="task-actions"><button className="icon-button small-icon" onClick={() => onEdit(task)} aria-label="Edit task"><MoreHorizontal size={17} /></button><button className="icon-button small-icon delete-action" onClick={() => onDelete(task)} aria-label="Delete task"><Trash2 size={15} /></button></div>
  </article>;
}

function TaskModal({ task, onClose, onSave }) {
  const [form, setForm] = useState({
    title: task?.title || '', description: task?.description || '', owner: task?.owner || '',
    due_date: task?.due_date || '', priority: task?.priority || 'medium', project: task?.project || '',
  });
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim()) { setLocalError('Give your task a title.'); return; }
    setSaving(true); setLocalError('');
    try { await onSave({ ...form, title: form.title.trim() }); }
    catch (error) { setLocalError(error.message); }
    finally { setSaving(false); }
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="task-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-header"><div><span className="section-kicker">TASK DETAILS</span><h2 id="modal-title">{task ? 'Edit task' : 'Create a task'}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div><form onSubmit={submit}><label className="form-field full-field">Task name<input autoFocus value={form.title} onChange={(event) => update('title', event.target.value)} placeholder="What needs to get done?" maxLength={180} /></label><label className="form-field full-field">Description <textarea rows="3" value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="Add a little context..." /></label><div className="form-two-col"><label className="form-field">Owner<input value={form.owner} onChange={(event) => update('owner', event.target.value)} placeholder="Unassigned" /></label><label className="form-field">Due date<input type="date" value={form.due_date} onChange={(event) => update('due_date', event.target.value)} /></label><label className="form-field">Priority<select value={form.priority} onChange={(event) => update('priority', event.target.value)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label className="form-field">Project<input value={form.project} onChange={(event) => update('project', event.target.value)} placeholder="e.g. Website launch" /></label></div>{localError && <div className="form-error"><AlertCircle size={14} /> {localError}</div>}<div className="modal-actions"><button type="button" className="text-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? <><LoaderCircle size={15} className="spin" /> Saving...</> : <><Check size={15} /> {task ? 'Save changes' : 'Create task'}</>}</button></div></form></div></div>;
}

export default App;
