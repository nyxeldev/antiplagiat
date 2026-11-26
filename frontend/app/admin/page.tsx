"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/client-api";
import { useSessionExpired, useUser } from "../account-shell";
import { ADMIN_ROLES } from "../shell/AppShell";
import {
  IconBuilding, IconCheck, IconCopy, IconLock, IconPencil, IconPlus, IconRefresh, IconSearch,
  IconShield, IconUser, IconUserPlus, IconUsers,
} from "../icons";
import { Pop, Rise } from "../motion";
import { Alert, Avatar, Button, Card, EmptyState, Field, IconButton, Input, Pagination, Select } from "../ui/primitives";
import { Dialog } from "../ui/Dialog";
import pageStyles from "../page.module.css";

const ROLE_LABEL: Record<string, string> = {
  talaba: "Talaba", ustoz: "Ustoz", kafedra_mudiri: "Kafedra mudiri", admin: "Administrator", super_admin: "Super admin",
};
const ROLE_CLASS: Record<string, string> = {
  talaba: "talaba", ustoz: "ustoz", kafedra_mudiri: "mudir", admin: "admin", super_admin: "super",
};
const ROLE_HINT: Record<string, string> = {
  talaba: "O‘z tekshiruvlari", ustoz: "+ korpusga taklif (ruxsat bilan)",
  kafedra_mudiri: "+ korpus boshqaruvi", admin: "+ admin panel",
};
const ASSIGNABLE_ROLES = ["talaba", "ustoz", "kafedra_mudiri", "admin"];
const UNASSIGNED = "";
const PAGE_SIZE = 10;

type AdminUser = {
  id: string; username: string; full_name: string | null; role: string; can_submit_to_corpus: boolean; enabled: boolean;
  kafedra_id: string | null; kafedra_nomi: string | null;
};
type Kafedra = {
  id: string; nomi: string; qisqa_kodi: string; created_at: string; user_count: number;
  mudiri: { id: string; username: string; full_name: string | null } | null;
};

function RoleTag({ role }: { role: string }) {
  return <span className={`role role-${ROLE_CLASS[role]}`}>
    {role === "super_admin" && <IconShield className="ic" />}{ROLE_LABEL[role]}
  </span>;
}

function slugify(value: string, maxLen: number): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, maxLen);
}
function suggestUsername(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return slugify(fullName, 24);
  return `${slugify(words[0]!, 1)}.${slugify(words[words.length - 1]!, 20)}`;
}
function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  const body = Array.from(bytes, b => chars[b % chars.length]).join("");
  return `${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export default function AdminPanel() {
  const user = useUser();
  const expired = useSessionExpired();
  const allowed = !!user && ADMIN_ROLES.has(user.role);

  const [tab, setTab] = useState<"users" | "kafedra">("users");
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [kafedraFilter, setKafedraFilter] = useState("");
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [total, setTotal] = useState(0);
  const [kq, setKq] = useState("");
  const [kafedraList, setKafedraList] = useState<Kafedra[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [addKafedraOpen, setAddKafedraOpen] = useState(false);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [editKafedra, setEditKafedra] = useState<Kafedra | null>(null);
  const [lockedUser, setLockedUser] = useState<AdminUser | null>(null);

  useEffect(() => {
    if (!allowed || tab !== "users") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: q.trim(), page: String(page) });
      if (roleFilter) params.set("role", roleFilter);
      if (kafedraFilter) params.set("kafedra", kafedraFilter);
      api(`/admin/users?${params}`, { signal: controller.signal })
        .then(result => { setUsers(result.items); setTotal(result.total); setError(null); })
        .catch(e => {
          if (controller.signal.aborted) return;
          if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Foydalanuvchilar ro‘yxati olinmadi.");
        });
    }, q ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [allowed, tab, q, roleFilter, kafedraFilter, page, version, expired]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api("/admin/kafedra", { signal: controller.signal })
      .then(result => { setKafedraList(result.items); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Kafedralar ro‘yxati olinmadi.");
      });
    return () => controller.abort();
  }, [allowed, version, expired]);

  function changeTab(next: "users" | "kafedra") { setTab(next); setError(null); }

  const visibleKafedra = kafedraList?.filter(k => k.nomi.toLowerCase().includes(kq.trim().toLowerCase())) ?? null;
  const hasNext = page * PAGE_SIZE < total;

  if (!user) return null;
  if (!allowed) {
    return <Rise><Card>
      <EmptyState icon={<IconShield />} title="Ruxsat yo‘q" description="Bu bo‘lim faqat administrator uchun." />
    </Card></Rise>;
  }

  return <Rise>
    <div className="page-hd">
      <div className="ttl">
        <h1 className="t-h1">Admin panel</h1>
        <p className="t-bl c-2 pretty">Foydalanuvchi hisoblarini yarating, rollarni belgilang va kafedralarni boshqaring.
          Tizimda ro‘yxatdan o‘tish yo‘q — barcha hisoblar shu yerda yaratiladi.</p>
      </div>
    </div>

    <div className="tabs" role="tablist">
      <button className={`tab ${tab === "users" ? "is-on" : ""}`} role="tab" type="button" aria-selected={tab === "users"}
        onClick={() => changeTab("users")}>
        <IconUsers className="ic ic-16" />Foydalanuvchilar<span className="count">{total || users?.length || ""}</span>
      </button>
      <button className={`tab ${tab === "kafedra" ? "is-on" : ""}`} role="tab" type="button" aria-selected={tab === "kafedra"}
        onClick={() => changeTab("kafedra")}>
        <IconBuilding className="ic ic-16" />Kafedralar<span className="count">{kafedraList?.length ?? ""}</span>
      </button>
    </div>

    {error && <Alert variant="error">{error} <button onClick={() => setVersion(v => v + 1)}
      style={{ background: "none", border: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", font: "inherit" }}>Qayta urinish</button></Alert>}

    {tab === "users" ? <>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <label className="input full-sm" style={{ flex: "1 1 300px", maxWidth: 380 }}>
          <IconSearch className="ic" />
          <input type="search" placeholder="Ism yoki login bo‘yicha qidirish" aria-label="Qidirish" value={q}
            onChange={e => { setQ(e.target.value); setPage(1); }} />
        </label>
        <div style={{ width: 170 }}>
          <Select aria-label="Rol bo‘yicha filtr" value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setPage(1); }}>
            <option value="">Barcha rollar</option>
            {ASSIGNABLE_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            <option value="super_admin">Super admin</option>
          </Select>
        </div>
        <div style={{ width: 210 }}>
          <Select aria-label="Kafedra bo‘yicha filtr" value={kafedraFilter} onChange={e => { setKafedraFilter(e.target.value); setPage(1); }}>
            <option value="">Barcha kafedralar</option>
            {kafedraList?.map(k => <option key={k.id} value={k.qisqa_kodi}>{k.nomi}</option>)}
          </Select>
        </div>
        <span className="grow" />
        <Button icon={<IconUserPlus />} onClick={() => setAddAccountOpen(true)}>Yangi foydalanuvchi</Button>
      </div>

      {users === null && !error ? <p className={pageStyles.muted}>Yuklanmoqda…</p> : users && (
        !users.length
          ? <EmptyState icon={<IconUser />} title="Topilmadi" description="Qidiruvga mos foydalanuvchi yo‘q." />
          : <div className="card" style={{ overflow: "hidden" }}>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Foydalanuvchi</th><th style={{ width: 170 }}>Rol</th><th>Kafedra / bo‘linma</th>
                    <th style={{ width: 160 }}>Korpusga taklif</th><th style={{ width: 90 }} /></tr></thead>
                  <tbody>
                    {users.map(row => {
                      const isSelf = row.id === user.id;
                      const isSuper = row.role === "super_admin";
                      return <tr key={row.id} className={isSelf ? "is-selected" : undefined}>
                        <td><span style={{ display: "flex", gap: 12, alignItems: "center" }}>
                          <Avatar name={row.full_name ?? row.username}
                            style={isSuper ? { background: "var(--oltin-100)", color: "var(--oltin-800)" }
                              : isSelf ? { background: "var(--ink-900)", color: "#fff" } : undefined} />
                          <span style={{ display: "flex", flexDirection: "column" }}>
                            <span className="t-lab c-1">{row.full_name || row.username}
                              {isSelf && <span className="badge badge-info" style={{ height: 20, marginLeft: 6 }}>Siz</span>}
                              {!row.enabled && <span className="badge" style={{ height: 20, marginLeft: 6 }}>O‘chirilgan</span>}</span>
                            <span className="t-monos c-3">{row.username}</span>
                          </span>
                        </span></td>
                        <td><RoleTag role={row.role} /></td>
                        <td className="t-bs">{row.kafedra_nomi ?? <span className="t-cap c-3">—</span>}</td>
                        <td>{row.role === "ustoz"
                          ? row.can_submit_to_corpus
                            ? <span className="badge badge-ok"><IconCheck className="ic" />Ruxsat berilgan</span>
                            : <span className="badge">Ruxsat yo‘q</span>
                          : <span className="t-cap c-3">—</span>}</td>
                        <td style={{ textAlign: "right" }}>
                          {isSuper
                            ? <Button variant="ghost" className="btn-sm" style={{ color: "var(--oltin-800)" }}
                                onClick={() => setLockedUser(row)}><IconLock className="ic ic-16" />Himoyalangan</Button>
                            : <IconButton label={`${row.full_name || row.username} — tahrirlash`} icon={<IconPencil className="ic ic-16" />}
                                className="btn-sm" onClick={() => setEditUser(row)} />}
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderTop: "1px solid var(--border-subtle)", gap: 12, flexWrap: "wrap" }}>
                <span className="t-bs c-3 tnum">{total} ta foydalanuvchidan {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)}</span>
                <Pagination page={page} hasNext={hasNext} onChange={next => { setUsers(null); setPage(next); }} />
              </div>
            </div>
      )}
    </> : <>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <label className="input full-sm" style={{ flex: "1 1 300px", maxWidth: 380 }}>
          <IconSearch className="ic" />
          <input type="search" placeholder="Kafedra nomi bo‘yicha qidirish" aria-label="Qidirish" value={kq}
            onChange={e => setKq(e.target.value)} />
        </label>
        <span className="grow" />
        <Button icon={<IconPlus />} onClick={() => setAddKafedraOpen(true)}>Kafedra qo‘shish</Button>
      </div>

      {kafedraList === null && !error ? <p className={pageStyles.muted}>Yuklanmoqda…</p> : visibleKafedra && (
        !visibleKafedra.length
          ? <EmptyState icon={<IconBuilding />} title="Topilmadi" description="Qidiruvga mos kafedra yo‘q." />
          : <div className="card" style={{ overflow: "hidden" }}>
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr><th>Kafedra</th><th style={{ width: 260 }}>Mudiri</th>
                    <th className="num" style={{ width: 160 }}>Foydalanuvchilar</th><th style={{ width: 90 }} /></tr></thead>
                  <tbody>
                    {visibleKafedra.map(k => <tr key={k.id}>
                      <td><span className="doc"><span className="doc-ic"><IconBuilding className="ic ic-16" /></span>
                        <span className="doc-name">{k.nomi}</span></span></td>
                      <td>{k.mudiri
                        ? <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                            <Avatar size="sm" name={k.mudiri.full_name ?? k.mudiri.username} />
                            <span className="t-bs c-1">{k.mudiri.full_name || k.mudiri.username}</span>
                          </span>
                        : <span className="badge badge-warn"><span className="dot" />Tayinlanmagan</span>}</td>
                      <td className="t-mono num">{k.user_count}</td>
                      <td style={{ textAlign: "right" }}>
                        <IconButton label="Tahrirlash" icon={<IconPencil className="ic ic-16" />} className="btn-sm"
                          onClick={() => setEditKafedra(k)} />
                      </td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            </div>
      )}
    </>}

    <AddAccountDialog open={addAccountOpen} kafedraList={kafedraList} onClose={() => setAddAccountOpen(false)}
      onAdded={() => { setAddAccountOpen(false); setVersion(v => v + 1); }} />
    <AddKafedraDialog open={addKafedraOpen} existingCodes={kafedraList?.map(k => k.qisqa_kodi) ?? []}
      onClose={() => setAddKafedraOpen(false)} onAdded={() => { setAddKafedraOpen(false); setVersion(v => v + 1); }} />
    <EditUserDialog key={`edit-user-${editUser?.id ?? "closed"}`} user={editUser} kafedraList={kafedraList} onClose={() => setEditUser(null)}
      onSaved={() => { setEditUser(null); setVersion(v => v + 1); }} />
    <EditKafedraDialog key={`edit-kafedra-${editKafedra?.id ?? "closed"}`} kafedra={editKafedra} onClose={() => setEditKafedra(null)}
      onSaved={() => { setEditKafedra(null); setVersion(v => v + 1); }} />
    <Dialog open={!!lockedUser} onClose={() => setLockedUser(null)} title="Himoyalangan hisob" width="460px"
      footer={<Button onClick={() => setLockedUser(null)}>Tushunarli</Button>}>
      <p className="t-bs c-2">{lockedUser?.full_name || lockedUser?.username} — Super admin</p>
      <p className="t-b c-2 pretty">Super admin hisoblarini hech kim — jumladan boshqa super adminlar ham — o‘zgartira olmaydi.
        Rol, kafedra va ma’lumotlar faqat o‘qish uchun ko‘rsatiladi.</p>
    </Dialog>
  </Rise>;
}

function AddAccountDialog({ open, onClose, onAdded, kafedraList }: {
  open: boolean; onClose: () => void; onAdded: () => void; kafedraList: Kafedra[] | null;
}) {
  const expired = useSessionExpired();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [password, setPassword] = useState(generatePassword());
  const [copied, setCopied] = useState(false);
  const [role, setRole] = useState("ustoz");
  const [qisqaKodi, setQisqaKodi] = useState(UNASSIGNED);
  const [corpusAccess, setCorpusAccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() {
    setFullName(""); setUsername(""); setUsernameTouched(false); setPassword(generatePassword()); setCopied(false);
    setRole("ustoz"); setQisqaKodi(UNASSIGNED); setCorpusAccess(false); setError(null);
  }
  function close() { if (busy) return; reset(); onClose(); }

  function onFullNameChange(value: string) {
    setFullName(value);
    if (!usernameTouched) setUsername(suggestUsername(value));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api("/admin/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(), password, role, full_name: fullName.trim() || undefined,
          qisqa_kodi: qisqaKodi || undefined, can_submit_to_corpus: role === "ustoz" ? corpusAccess : undefined,
        }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Akkaunt yaratilmadi.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title="Yangi foydalanuvchi" width="600px">
    <form onSubmit={submit} className="stack-sm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p className="t-bs c-2 pretty">Hisob faqat administrator tomonidan yaratiladi. Kirish ma’lumotlarini foydalanuvchiga o‘zingiz yetkazasiz.</p>
      <Field label="To‘liq ism" htmlFor="admin-new-fullname" optional>
        <Input id="admin-new-fullname" value={fullName} disabled={busy} onChange={e => onFullNameChange(e.target.value)} />
      </Field>
      <Field label="Login" htmlFor="admin-new-username" hint="Lotin harflari, nuqta va raqamlar. Masalan: g.karimova">
        <Input id="admin-new-username" required maxLength={64} value={username} disabled={busy}
          onChange={e => { setUsernameTouched(true); setUsername(e.target.value); }} />
      </Field>
      <Field label="Vaqtinchalik parol" htmlFor="admin-new-password" hint="Foydalanuvchiga xavfsiz yo‘l bilan yetkazing.">
        <div style={{ display: "flex", gap: 8 }}>
          <div className="input" style={{ flex: 1 }}>
            <span className="t-mono c-1" style={{ flex: 1 }}>{password}</span>
            <button className="input-btn" type="button" aria-label="Nusxalash" disabled={busy}
              onClick={() => { navigator.clipboard?.writeText(password); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <IconCheck className="ic ic-16" /> : <IconCopy className="ic ic-16" />}
            </button>
          </div>
          <Button type="button" variant="secondary" icon={<IconRefresh className="ic ic-16" />} disabled={busy}
            onClick={() => setPassword(generatePassword())}>Yangilash</Button>
        </div>
      </Field>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend className="label" style={{ marginBottom: 6 }}>Rol</legend>
        <div className="stack-sm" style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 }}>
          {ASSIGNABLE_ROLES.map(r => <label key={r} style={{
            display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 12, cursor: "pointer",
            border: `1px solid ${role === r ? "var(--lapis-500)" : "var(--border-default)"}`,
            background: role === r ? "var(--lapis-25)" : "#fff", boxShadow: role === r ? "var(--ring)" : undefined,
          }}>
            <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} disabled={busy}
              style={{ position: "absolute", opacity: 0, width: 0, height: 0 }} />
            <span className={`radio ${role === r ? "is-on" : ""}`} style={{ marginTop: 1 }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span className="t-lab c-1">{ROLE_LABEL[r]}</span><span className="t-cap c-3">{ROLE_HINT[r]}</span>
            </span>
          </label>)}
        </div>
        <span className="hint" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <IconLock className="ic ic-14" />Super admin hisoblari bu yerda yaratilmaydi va o‘zgartirilmaydi.
        </span>
      </fieldset>
      <Field label="Kafedra" htmlFor="admin-new-kafedra" optional>
        <Select id="admin-new-kafedra" value={qisqaKodi} disabled={busy} onChange={e => setQisqaKodi(e.target.value)}>
          <option value={UNASSIGNED}>— biriktirilmagan —</option>
          {kafedraList?.map(k => <option key={k.id} value={k.qisqa_kodi}>{k.nomi}</option>)}
        </Select>
      </Field>
      {role === "ustoz" && <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: 14, borderRadius: 12, background: "var(--firuza-50)", border: "1px solid var(--firuza-100)" }}>
        <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="t-lab c-1">Korpusga hujjat taklif qilish ruxsati</span>
          <span className="t-cap c-2">Yoqilganda menyuda «Korpusga taklif» bo‘limi paydo bo‘ladi.</span>
        </span>
        <button className={`switch ${corpusAccess ? "is-on" : ""}`} type="button" role="switch" aria-checked={corpusAccess}
          aria-label="Korpusga taklif ruxsati" disabled={busy} onClick={() => setCorpusAccess(v => !v)} />
      </div>}

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>Bekor qilish</Button>
        <Button type="submit" icon={<IconUserPlus className="ic" />} loading={busy} disabled={!username.trim() || !password}>
          Foydalanuvchi yaratish
        </Button>
      </div>
    </form>
  </Dialog>;
}

function EditUserDialog({ user, kafedraList, onClose, onSaved }: {
  user: AdminUser | null; kafedraList: Kafedra[] | null; onClose: () => void; onSaved: () => void;
}) {
  const me = useUser();
  const expired = useSessionExpired();
  // Initial state is derived straight from `user` rather than synced via a
  // useEffect: the parent remounts this component (key={user?.id}) every
  // time a different row's dialog opens, so a fresh instance already starts
  // with the right values -- no separate sync-on-change effect needed.
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [role, setRole] = useState(user?.role ?? "talaba");
  const [qisqaKodi, setQisqaKodi] = useState(
    (user?.kafedra_id && kafedraList?.find(k => k.id === user.kafedra_id)?.qisqa_kodi) || UNASSIGNED);
  const [corpusAccess, setCorpusAccess] = useState(user?.can_submit_to_corpus ?? false);
  const [enabled, setEnabled] = useState(user?.enabled ?? true);
  const [confirmingRole, setConfirmingRole] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const isSelf = !!user && !!me && user.id === me.id;

  function close() { if (busy) return; setConfirmingRole(false); onClose(); }

  async function applyChanges() {
    if (!user || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      if (fullName.trim() !== (user.full_name ?? "")) {
        await api(`/admin/users/${user.id}/full-name`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: fullName.trim() }),
        });
      }
      if (role !== user.role) {
        await api(`/admin/users/${user.id}/role`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }),
        });
      }
      const currentKodi = (user.kafedra_id && kafedraList?.find(k => k.id === user.kafedra_id)?.qisqa_kodi) || UNASSIGNED;
      if (qisqaKodi !== currentKodi) {
        await api(`/admin/users/${user.id}/kafedra`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ qisqa_kodi: qisqaKodi || null }),
        });
      }
      if (role === "ustoz" && corpusAccess !== user.can_submit_to_corpus) {
        await api(`/users/${user.id}/corpus-submission-access`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: corpusAccess }),
        });
      }
      if (!isSelf && enabled !== user.enabled) {
        await api(`/admin/users/${user.id}/enabled`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
        });
      }
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "O‘zgarishlar saqlanmadi.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (user && role !== user.role) setConfirmingRole(true);
    else applyChanges();
  }

  if (!user) return null;

  if (confirmingRole) {
    return <Dialog open onClose={close} title="Rolni o‘zgartirishni tasdiqlang" width="520px" footer={<>
      <Button variant="secondary" onClick={() => setConfirmingRole(false)} disabled={busy}>Bekor qilish</Button>
      <Button onClick={applyChanges} loading={busy}>Ha, rolni o‘zgartirish</Button>
    </>}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: 14, borderRadius: 12, border: "1px solid var(--border-subtle)", background: "var(--ink-25)" }}>
        <span className="t-lab c-1">{user.full_name || user.username}</span><span className="grow" />
        <RoleTag role={user.role} /><span className="t-cap c-3">→</span><RoleTag role={role} />
      </div>
      <p className="t-b c-2 pretty">Foydalanuvchi endi <b className="c-1">{ROLE_LABEL[role]}</b> ({ROLE_HINT[role]}) sifatida ishlaydi.</p>
      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>
    </Dialog>;
  }

  return <Dialog open onClose={close} title="Foydalanuvchini tahrirlash" width="600px">
    <form onSubmit={submit} className="stack-sm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p className="t-bs c-2 pretty">{user.full_name || user.username} — {user.username}</p>
      <Field label="To‘liq ism" htmlFor="admin-edit-fullname" optional>
        <Input id="admin-edit-fullname" value={fullName} disabled={busy} onChange={e => setFullName(e.target.value)} />
      </Field>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend className="label" style={{ marginBottom: 6 }}>Rol</legend>
        <div className="stack-sm" style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 }}>
          {ASSIGNABLE_ROLES.map(r => <label key={r} style={{
            display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 12, cursor: "pointer",
            border: `1px solid ${role === r ? "var(--lapis-500)" : "var(--border-default)"}`,
            background: role === r ? "var(--lapis-25)" : "#fff", boxShadow: role === r ? "var(--ring)" : undefined,
          }}>
            <input type="radio" name="edit-role" value={r} checked={role === r} onChange={() => setRole(r)} disabled={busy}
              style={{ position: "absolute", opacity: 0, width: 0, height: 0 }} />
            <span className={`radio ${role === r ? "is-on" : ""}`} style={{ marginTop: 1 }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span className="t-lab c-1">{ROLE_LABEL[r]}</span><span className="t-cap c-3">{ROLE_HINT[r]}</span>
            </span>
          </label>)}
        </div>
        <span className="hint" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <IconLock className="ic ic-14" />Super admin hisoblari bu yerda yaratilmaydi va o‘zgartirilmaydi.
        </span>
      </fieldset>
      <Field label="Kafedra" htmlFor="admin-edit-kafedra" optional>
        <Select id="admin-edit-kafedra" value={qisqaKodi} disabled={busy} onChange={e => setQisqaKodi(e.target.value)}>
          <option value={UNASSIGNED}>— biriktirilmagan —</option>
          {kafedraList?.map(k => <option key={k.id} value={k.qisqa_kodi}>{k.nomi}</option>)}
        </Select>
      </Field>
      {role === "ustoz" && <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: 14, borderRadius: 12, background: "var(--firuza-50)", border: "1px solid var(--firuza-100)" }}>
        <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="t-lab c-1">Korpusga hujjat taklif qilish ruxsati</span>
          <span className="t-cap c-2">Yoqilganda menyuda «Korpusga taklif» bo‘limi paydo bo‘ladi.</span>
        </span>
        <button className={`switch ${corpusAccess ? "is-on" : ""}`} type="button" role="switch" aria-checked={corpusAccess}
          aria-label="Korpusga taklif ruxsati" disabled={busy} onClick={() => setCorpusAccess(v => !v)} />
      </div>}
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: 14, borderRadius: 12, border: "1px solid var(--border-subtle)" }}>
        <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="t-lab c-1">Hisob faol</span>
          <span className="t-cap c-2">{isSelf ? "O‘z akkauntingizni o‘chira olmaysiz." : "O‘chirilgan hisob tizimga kira olmaydi."}</span>
        </span>
        <button className={`switch ${enabled ? "is-on" : ""} ${isSelf ? "is-disabled" : ""}`} type="button" role="switch"
          aria-checked={enabled} aria-label="Hisob faol" disabled={busy || isSelf} onClick={() => setEnabled(v => !v)} />
      </div>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>Bekor qilish</Button>
        <Button type="submit" loading={busy}>O‘zgarishlarni saqlash</Button>
      </div>
    </form>
  </Dialog>;
}

function AddKafedraDialog({ open, onClose, onAdded, existingCodes }: {
  open: boolean; onClose: () => void; onAdded: () => void; existingCodes: string[];
}) {
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() { setNomi(""); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nomi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const base = slugify(nomi, 24) || "kafedra";
      let qisqaKodi = base, attempt = 1;
      while (existingCodes.includes(qisqaKodi)) { attempt += 1; qisqaKodi = `${base}${attempt}`.slice(0, 32); }
      await api("/admin/kafedra", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nomi: nomi.trim(), qisqa_kodi: qisqaKodi }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Kafedra yaratilmadi.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title="Kafedra qo‘shish" width="480px">
    <form onSubmit={submit} className="stack-sm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Field label="Kafedra nomi" htmlFor="admin-new-kafedra-nomi">
        <Input id="admin-new-kafedra-nomi" required maxLength={300} placeholder="Masalan: Raqamli iqtisodiyot kafedrasi"
          value={nomi} disabled={busy} onChange={e => setNomi(e.target.value)} />
      </Field>
      <Alert variant="info">Mudirni keyin «Foydalanuvchilar» bo‘limida rol orqali tayinlaysiz.</Alert>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>Bekor qilish</Button>
        <Button type="submit" icon={<IconPlus className="ic" />} loading={busy} disabled={!nomi.trim()}>Qo‘shish</Button>
      </div>
    </form>
  </Dialog>;
}

function EditKafedraDialog({ kafedra, onClose, onSaved }: { kafedra: Kafedra | null; onClose: () => void; onSaved: () => void }) {
  const expired = useSessionExpired();
  // See EditUserDialog's comment: the parent remounts this with
  // key={kafedra?.id}, so deriving the initial value straight from the prop
  // is enough -- no sync-on-change effect needed.
  const [nomi, setNomi] = useState(kafedra?.nomi ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function close() { if (busy) return; onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!kafedra || !nomi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api(`/admin/kafedra/${kafedra.id}/nomi`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nomi: nomi.trim() }),
      });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Kafedra yangilanmadi.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  if (!kafedra) return null;
  return <Dialog open onClose={close} title="Kafedrani tahrirlash" width="480px">
    <form onSubmit={submit} className="stack-sm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Field label="Kafedra nomi" htmlFor="admin-edit-kafedra-nomi">
        <Input id="admin-edit-kafedra-nomi" required maxLength={300} value={nomi} disabled={busy}
          onChange={e => setNomi(e.target.value)} />
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>Bekor qilish</Button>
        <Button type="submit" loading={busy} disabled={!nomi.trim()}>Saqlash</Button>
      </div>
    </form>
  </Dialog>;
}
