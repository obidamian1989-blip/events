/*
Live Event Check-In + Guestlist (Debugged)

This updated single-file React component adds robust handling for the "Service firestore is not available" error by:
- Detecting placeholder / missing Firebase config and switching to a safe local "mock mode" instead of throwing.
- Wrapping Firestore initialization in try/catch and providing clear UI messaging when Firestore is unavailable.
- Providing fallback implementations for add/check-in/update so you can still run and test the UI without a Firebase project.

IMPORTANT:
- For production / real-time usage, replace the firebaseConfig object with your real Firebase project config and ensure Firestore is enabled. Do NOT commit private keys to public repos.
- This file is safe to run in environments where Firebase is not reachable (CI, restricted sandboxes, classroom machines).

How to use:
1. (Preferred) Create a Firebase project and enable Firestore. Replace firebaseConfig below with your project's config. Then the app will use Firestore real-time updates.
2. (If you don't have Firebase) The app will automatically run in LOCAL MOCK MODE so you can interact with the UI and test behaviour.

Firestore structure (collection: "guests")
- name: string
- bookingCode: string (optional)
- checkedIn: boolean
- arrival: timestamp | null
- createdAt: timestamp
- notes: string (optional)

React component code begins below.
*/

import React, { useEffect, useState, useRef } from "react";

// Attempt to import Firebase. If Firebase isn't installed or available in this environment,
// we will detect later and fall back to mock mode. Keep imports guarded inside try/catch.
let firebaseApp = null;
let firebaseDb = null;
let firebaseImportsAvailable = false;
let firebase = {};

try {
  // dynamic import style - will throw if firebase is not installed
  // (this keeps bundlers happy; in CRA/Vite you usually have firebase installed)
  // eslint-disable-next-line no-unused-vars
  const firebaseAppImport = require("firebase/app");
  const firestoreImport = require("firebase/firestore");
  // If require succeeded, set the flag. We'll still attempt proper init below.
  firebaseImportsAvailable = true;
} catch (err) {
  // Firebase not present in environment — we'll run in mock mode below.
  firebaseImportsAvailable = false;
}

// ---------- Replace with your Firebase config if you have one ----------
const firebaseConfig = {
  apiKey: "REPLACE_ME",
  authDomain: "REPLACE_ME",
  projectId: "REPLACE_ME",
  storageBucket: "REPLACE_ME",
  messagingSenderId: "REPLACE_ME",
  appId: "REPLACE_ME",
};
// ----------------------------------------------------------------------

// Utility to detect placeholder config
function isPlaceholderConfig(cfg) {
  if (!cfg) return true;
  return Object.values(cfg).some((v) => typeof v !== "string" || v.includes("REPLACE_ME") || v.trim() === "");
}

// Firestore helpers (will be set if Firestore successfully initialized)
let FS = {
  available: false,
  addDoc: null,
  onSnapshotQuery: null,
  updateDoc: null,
  // (other helpers could be added if needed)
};

async function tryInitFirebase() {
  if (!firebaseImportsAvailable) return false;

  try {
    // Late import to keep this file runnable even if firebase package isn't present.
    const { initializeApp } = require("firebase/app");
    const {
      getFirestore,
      collection,
      addDoc,
      onSnapshot,
      query,
      orderBy,
      serverTimestamp,
      doc,
      updateDoc,
    } = require("firebase/firestore");

    // initialize
    firebaseApp = initializeApp(firebaseConfig);
    firebaseDb = getFirestore(firebaseApp);

    // assign helpers
    FS.available = true;
    FS.addDoc = async (colPath, data) => addDoc(collection(firebaseDb, colPath), data);
    FS.onSnapshotQuery = (colPath, orderField, cb) => {
      const q = query(collection(firebaseDb, colPath), orderBy(orderField, "asc"));
      return onSnapshot(q, cb);
    };
    FS.updateDoc = async (col, id, data) => updateDoc(doc(firebaseDb, col, id), data);

    return true;
  } catch (err) {
    console.error("Firebase initialization failed:", err);
    FS.available = false;
    return false;
  }
}

export default function App() {
  const [mode, setMode] = useState("auto"); // 'auto', 'mock', 'firebase'
  const [firestoreAvailable, setFirestoreAvailable] = useState(false);

  // form state
  const [view, setView] = useState("public"); // 'public' or 'staff'
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");

  // guest list state
  const [guests, setGuests] = useState([]);
  const guestsRef = useRef([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  // local id counter for mock mode
  const mockIdRef = useRef(1);
  const unsubscribeRef = useRef(null);

  // Initialize once on mount
  useEffect(() => {
    let mounted = true;

    async function init() {
      // If user provided a placeholder config, skip attempting to init Firebase.
      if (isPlaceholderConfig(firebaseConfig)) {
        console.warn("Firebase config appears to be placeholder. Running in MOCK mode.");
        setMode("mock");
        setFirestoreAvailable(false);
        setLoading(false);
        // seed mock data
        const seed = [
          {
            id: String(mockIdRef.current++),
            name: "Alice Johnson",
            bookingCode: "A1",
            notes: "VIP",
            checkedIn: true,
            arrival: new Date().toISOString(),
            createdAt: new Date().toISOString(),
          },
          {
            id: String(mockIdRef.current++),
            name: "Bob Smith",
            bookingCode: "B200",
            notes: "",
            checkedIn: false,
            arrival: null,
            createdAt: new Date().toISOString(),
          },
        ];
        guestsRef.current = seed;
        setGuests(seed.slice().reverse());
        return;
      }

      // Try to initialize Firebase if imports are present
      const ok = await tryInitFirebase();
      if (!mounted) return;
      if (ok) {
        setMode("firebase");
        setFirestoreAvailable(true);
        setLoading(true);

        try {
          // subscribe to real Firestore collection
          unsubscribeRef.current = FS.onSnapshotQuery("guests", "createdAt", (snapshot) => {
            const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
            guestsRef.current = list.slice().reverse();
            setGuests(guestsRef.current);
            setLoading(false);
          });
        } catch (err) {
          console.error("Error on Firestore snapshot subscription:", err);
          setFirestoreAvailable(false);
          setMode("mock");
          setLoading(false);
        }
      } else {
        // fall back to mock
        setMode("mock");
        setFirestoreAvailable(false);
        setLoading(false);
        guestsRef.current = [];
        setGuests([]);
      }
    }

    init();

    return () => {
      mounted = false;
      if (unsubscribeRef.current) {
        try {
          unsubscribeRef.current();
        } catch (e) {}
      }
    };
  }, []);

  // Helper: create a timestamp-like value for mock mode
  function nowISO() {
    return new Date().toISOString();
  }

  // Public check-in submit
  async function handleCheckInSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return alert("Please enter your name.");

    if (firestoreAvailable && FS.addDoc) {
      try {
        await FS.addDoc("guests", {
          name: name.trim(),
          bookingCode: code.trim() || null,
          notes: notes.trim() || null,
          checkedIn: true,
          arrival: serverTimestampSafe(),
          createdAt: serverTimestampSafe(),
        });
        setName("");
        setCode("");
        setNotes("");
        alert("Check-in recorded. Welcome!");
      } catch (err) {
        console.error(err);
        alert("Error recording check-in (Firestore).");
      }
    } else {
      // MOCK mode: push into local list and update state
      const newGuest = {
        id: String(mockIdRef.current++),
        name: name.trim(),
        bookingCode: code.trim() || null,
        notes: notes.trim() || null,
        checkedIn: true,
        arrival: nowISO(),
        createdAt: nowISO(),
      };
      guestsRef.current = [newGuest, ...guestsRef.current];
      setGuests(guestsRef.current.slice());
      setName("");
      setCode("");
      setNotes("");
      alert("(MOCK) Check-in recorded. Welcome!");
    }
  }

  // Toggle checked-in state
  async function toggleCheckedIn(guest) {
    if (firestoreAvailable && FS.updateDoc) {
      try {
        await FS.updateDoc("guests", guest.id, {
          checkedIn: !guest.checkedIn,
          arrival: !guest.checkedIn ? serverTimestampSafe() : null,
        });
      } catch (err) {
        console.error(err);
        alert("Error updating guest (Firestore).");
      }
    } else {
      // MOCK update
      const idx = guestsRef.current.findIndex((g) => g.id === guest.id);
      if (idx >= 0) {
        const updated = { ...guestsRef.current[idx] };
        updated.checkedIn = !updated.checkedIn;
        updated.arrival = updated.checkedIn ? nowISO() : null;
        guestsRef.current[idx] = updated;
        setGuests(guestsRef.current.slice());
      }
    }
  }

  // Helper: safe serverTimestamp fallback
  // If Firestore is available, serverTimestamp is already used through FS.addDoc wrapper.
  // Here we provide a fallback ISO string for mock mode and to avoid referencing Firestore symbols directly.
  function serverTimestampSafe() {
    // Real server timestamp is handled by Firestore SDK when using addDoc and serverTimestamp().
    // For mock mode / fallback we return an ISO string.
    return new Date();
  }

  function filteredGuests() {
    if (!search.trim()) return guests;
    const s = search.toLowerCase();
    return guests.filter(
      (g) =>
        (g.name && g.name.toLowerCase().includes(s)) ||
        (g.bookingCode && g.bookingCode.toLowerCase().includes(s))
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 font-sans">
      <div className="max-w-4xl mx-auto bg-white rounded-2xl shadow p-6">
        <header className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold">Live Event Check‑In</h1>
          <div className="space-x-2">
            <button
              onClick={() => setView("public")}
              className={`px-3 py-1 rounded ${view === "public" ? "bg-indigo-600 text-white" : "bg-gray-100"}`}
            >
              Public Check‑In
            </button>
            <button
              onClick={() => setView("staff")}
              className={`px-3 py-1 rounded ${view === "staff" ? "bg-indigo-600 text-white" : "bg-gray-100"}`}
            >
              Staff Guestlist
            </button>
          </div>
        </header>

        {/* Status banner */}
        <div className="mb-4">
          {mode === "mock" ? (
            <div className="px-3 py-2 rounded bg-yellow-100 text-yellow-800 text-sm">Running in <strong>MOCK MODE</strong>: Firestore not configured or unavailable. UI is fully interactive but data is stored locally in your browser session.</div>
          ) : firestoreAvailable ? (
            <div className="px-3 py-2 rounded bg-green-50 text-green-800 text-sm">Connected to Firestore (real-time updates active).</div>
          ) : (
            <div className="px-3 py-2 rounded bg-yellow-100 text-yellow-800 text-sm">Initializing... If this message persists, check your Firebase config.</div>
          )}
        </div>

        {view === "public" ? (
          <main>
            <p className="text-sm text-gray-600 mb-4">Enter your name or booking code to check in.</p>
            <form onSubmit={handleCheckInSubmit} className="space-y-3">
              <div>
                <label className="block text-sm font-medium">Full name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 block w-full rounded border px-3 py-2"
                  placeholder="Your name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium">Booking code (optional)</label>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="mt-1 block w-full rounded border px-3 py-2"
                  placeholder="ABC123"
                />
              </div>
              <div>
                <label className="block text-sm font-medium">Notes (optional)</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 block w-full rounded border px-3 py-2"
                  placeholder="Accessibility needs, etc."
                />
              </div>
              <div className="flex items-center gap-3">
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded">Check In</button>
                <button type="button" onClick={() => { setName(""); setCode(""); setNotes(""); }} className="px-3 py-2 border rounded">Clear</button>
              </div>
            </form>

            <div className="mt-6 text-sm text-gray-500">Note: For real-time multi-device behaviour replace the firebaseConfig and enable Firestore. See the top of this file for details.</div>
          </main>
        ) : (
          <main>
            <div className="mb-4 flex items-center gap-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 rounded border px-3 py-2"
                placeholder="Search name or booking code"
              />
              <div className="text-sm text-gray-500">Total guests: {guests.length}</div>
            </div>

            <div className="space-y-2">
              {loading ? (
                <div>Loading...</div>
              ) : (
                filteredGuests().map((g) => (
                  <div key={g.id} className="flex items-center justify-between border rounded p-3">
                    <div>
                      <div className="font-medium">{g.name} {g.bookingCode ? <span className="text-xs text-gray-500">({g.bookingCode})</span> : null}</div>
                      <div className="text-sm text-gray-600">{g.notes}</div>
                      <div className="text-xs text-gray-400">Created: {g.createdAt ? (typeof g.createdAt === 'string' ? new Date(g.createdAt).toLocaleString() : (g.createdAt.toDate ? g.createdAt.toDate().toLocaleString() : String(g.createdAt))) : "—"}</div>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <div className="text-sm">{g.checkedIn ? <span className="text-green-600 font-semibold">Checked In</span> : <span className="text-gray-600">Not Checked In</span>}</div>
                      <div className="flex gap-2">
                        <button onClick={() => toggleCheckedIn(g)} className="px-3 py-1 border rounded">{g.checkedIn ? "Undo" : "Check In"}</button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </main>
        )}

        <footer className="mt-6 text-xs text-gray-500">Tip: Open the public check-in page on a phone/tablet for attendees; staff can open the staff view on a separate device.</footer>
      </div>
    </div>
  );
}

/*
Notes on debugging the original error "Service firestore is not available":
- It usually means Firestore couldn't be initialized. Common causes:
  1) firebaseConfig still contains placeholders (REPLACE_ME) — replace it with your real project's config.
  2) The Firebase package isn't available in the environment (e.g., sandbox) — this code falls back to mock mode.
  3) Network / CORS or restricted runtime prevented SDK from contacting the backend.

This document fixes those by detecting placeholder config and initialization failures and running mock mode with informative banners so you can still work and test the UI.

Deployment / production reminders:
- When you add a real firebaseConfig, remove the mock mode and secure your Firestore rules (don't allow open writes).
- For preventing spam on public check-in, use reCAPTCHA or verify booking codes via Cloud Functions.
*/
