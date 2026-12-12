import { useEffect, useRef, useState, type FormEvent } from "react";
import AdminDeleteDialog from "../../components/AdminDeleteDialog";
import { createUser, deleteUser, loadUsers, setUserActive, updateUser } from "./userRepo";
import {
  PERMISSION_OPTIONS,
  ROLE_LABELS,
  permissionLabels,
  permissionsForUser,
  type PermissionKey,
  type SessionUser,
  type User,
  type UserRole
} from "./types";

interface EditorState {
  mode: "add" | "edit";
  id: string;
  name: string;
  username: string;
  role: UserRole;
  pin: string;
  permissions: PermissionKey[];
}

const emptyEditor: EditorState = {
  mode: "add",
  id: "",
  name: "",
  username: "",
  role: "cashier",
  pin: "",
  permissions: ["invoices"]
};

export default function UsersPage({ currentUser }: { currentUser: SessionUser }) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<User | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function reload() {
    setUsers(await loadUsers());
  }

  useEffect(() => {
    let active = true;
    loadUsers()
      .then((rows) => {
        if (active) setUsers(rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "تعذر تحميل المستخدمين");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (editor) formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [editor?.mode, editor?.id]);

  function openEdit(user: User) {
    setEditor({
      mode: "edit",
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      pin: "",
      permissions: permissionsForUser(user)
    });
    setError("");
    setStatus("");
    setDeleteCandidate(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setError("");
    setStatus("");

    if (editor.mode === "add" && !editor.pin) {
      setError("أدخل رمزًا من 4 إلى 8 أرقام للمستخدم الجديد");
      return;
    }
    if (editor.mode === "edit" && editor.id === currentUser.id && editor.role !== currentUser.role) {
      setError("لا يمكنك تغيير صلاحية حسابك الحالي");
      return;
    }

    setSaving(true);
    try {
      if (editor.mode === "add") {
        await createUser({
          name: editor.name,
          username: editor.username,
          role: editor.role,
          pin: editor.pin,
          permissions: editor.permissions
        });
        setStatus("تمت إضافة المستخدم.");
      } else {
        await updateUser(editor.id, {
          name: editor.name,
          username: editor.username,
          role: editor.role,
          pin: editor.pin || undefined,
          permissions: editor.permissions
        });
        setStatus("تم تحديث المستخدم.");
      }
      await reload();
      setEditor(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر حفظ المستخدم");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(user: User) {
    setError("");
    setStatus("");
    if (user.id === currentUser.id) {
      setError("لا يمكنك تعطيل حسابك الحالي");
      return;
    }
    try {
      await setUserActive(user.id, !user.active);
      await reload();
      setStatus(user.active ? "تم تعطيل الحساب." : "تم تفعيل الحساب.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر تغيير حالة الحساب");
    }
  }

  async function handleDelete(user: User, adminPin?: string) {
    setError(""); setStatus("");
    if (user.id === currentUser.id) { setError("لا يمكنك حذف حسابك الحالي"); return; }
    try {
      await deleteUser(user.id, adminPin); await reload(); setDeleteCandidate(null); setStatus("تم حذف المستخدم.");
      if (editor?.id === user.id) setEditor(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "تعذر حذف المستخدم"); }
  }


  const activeManagers = users.filter((user) => user.role === "manager" && user.active).length;

  return (
    <section className="catalog-page" aria-labelledby="users-title">
      <div className="catalog-heading">
        <div className="page-heading">
          <span className="role-badge">للمدير</span>
          <h2 id="users-title">المستخدمون</h2>
          <p>المدير يدير كل الأقسام، والكاشير يبيع ويطبع الفواتير فقط. الصلاحية هنا تحكم الواجهة على هذا الجهاز.</p>
        </div>
        <button
          type="button"
          className="catalog-add"
          onClick={() => { setEditor({ ...emptyEditor }); setError(""); setStatus(""); }}
        >
          <span aria-hidden="true">+</span>
          مستخدم جديد
        </button>
      </div>

      <div className="inventory-summary">
        <span><strong>{users.length}</strong> مستخدم</span>
        <span><strong>{activeManagers}</strong> مدير نشط</span>
      </div>

      {editor && (
        <form ref={formRef} className="settings-group catalog-form" onSubmit={handleSubmit} aria-label={editor.mode === "edit" ? "تعديل مستخدم" : "إضافة مستخدم"}>
          <div className="group-heading">
            <h3>{editor.mode === "edit" ? "تعديل مستخدم" : "مستخدم جديد"}</h3>
            <p>{editor.mode === "edit" ? "اترك الرمز فارغًا للإبقاء على الرمز الحالي." : "الرمز من 4 إلى 8 أرقام."}</p>
          </div>

          <div className="field-grid">
            <label>
              الاسم الكامل
              <input
                value={editor.name}
                onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                maxLength={60}
                required
                autoFocus
              />
            </label>
            <label>
              اسم الدخول
              <input
                value={editor.username}
                onChange={(event) => setEditor({ ...editor, username: event.target.value })}
                autoCapitalize="none"
                spellCheck={false}
                maxLength={24}
                required
              />
            </label>
          </div>

          <div className="field-grid">
            <label>
              الصلاحية
              <select
                value={editor.role}
                onChange={(event) => setEditor({ ...editor, role: event.target.value as UserRole })}
                disabled={editor.mode === "edit" && editor.id === currentUser.id}
              >
                <option value="manager">مدير</option>
                <option value="cashier">كاشير</option>
              </select>
            </label>
            <label>
              {editor.mode === "edit" ? "رمز جديد (اختياري)" : "الرمز"}
              <input
                type="password"
                inputMode="numeric"
                value={editor.pin}
                onChange={(event) => setEditor({ ...editor, pin: event.target.value.replace(/\D/g, "").slice(0, 8) })}
                placeholder={editor.mode === "edit" ? "اتركه فارغًا" : "4 أرقام على الأقل"}
                required={editor.mode === "add"}
              />
            </label>
          </div>

          {editor.role === "cashier" ? (
            <fieldset className="permission-fieldset">
              <legend>صلاحيات إضافية للكاشير</legend>
              <p>البيع متاح دائمًا. اختر الأقسام التي يستطيع فتحها وإدارتها.</p>
              <div className="permission-grid">
                {PERMISSION_OPTIONS.map((option) => (
                  <label className="permission-option" key={option.key}>
                    <input
                      type="checkbox"
                      checked={editor.permissions.includes(option.key)}
                      onChange={(event) => {
                        setEditor({
                          ...editor,
                          permissions: event.target.checked
                            ? [...editor.permissions, option.key]
                            : editor.permissions.filter((key) => key !== option.key)
                        });
                      }}
                    />
                    <span>
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <p className="permission-note">المدير يملك كل الأقسام تلقائيًا.</p>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="catalog-form-actions">
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "جارٍ الحفظ..." : "حفظ المستخدم"}
            </button>
            <button type="button" className="secondary-button" onClick={() => { setEditor(null); setError(""); }}>
              إلغاء
            </button>
          </div>
        </form>
      )}

      {!editor && error && <p className="form-error" role="alert">{error}</p>}
      {!editor && status && <p className="form-success" role="status">{status}</p>}

      {loading ? (
        <p className="catalog-empty">جارٍ تحميل المستخدمين...</p>
      ) : (
        <ul className="catalog-list">
          {users.map((user) => (
            <li className="catalog-row" key={user.id}>
              <div className="catalog-row-main">
                <strong>
                  {user.name}
                  {user.id === currentUser.id && <span className="catalog-chip me-chip">أنت</span>}
                </strong>
                <span className="catalog-meta">
                  <span className="catalog-chip">{ROLE_LABELS[user.role]}</span>
                  <span className={user.active ? "catalog-chip user-active" : "catalog-chip user-inactive"}>
                    {user.active ? "نشط" : "معطّل"}
                  </span>
                  <span className="catalog-sub" dir="ltr">{user.username}</span>
                </span>
                {user.role === "cashier" && (
                  <span className="catalog-sub">
                    {permissionLabels(permissionsForUser(user)).join(" · ") || "البيع فقط"}
                  </span>
                )}
              </div>
              <div className="catalog-row-actions">
                <button type="button" className="secondary-button" onClick={() => openEdit(user)}>تعديل</button>
                <button
                  type="button"
                  className="text-button"
                  disabled={user.id === currentUser.id}
                  onClick={() => void toggleActive(user)}
                >
                  {user.active ? "تعطيل" : "تفعيل"}
                </button>
                <button type="button" className="text-button danger" disabled={user.id===currentUser.id} onClick={()=>setDeleteCandidate(user)}>حذف</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    
      {deleteCandidate&&<AdminDeleteDialog title={`حذف المستخدم «${deleteCandidate.name}»`} description="سيتم حذف الحساب نهائيًا مع الحفاظ على سجل النشاط السابق إن وُجد." onCancel={()=>setDeleteCandidate(null)} onConfirm={(adminPin)=>void handleDelete(deleteCandidate,adminPin)}/>}
    </section>
  );
}
