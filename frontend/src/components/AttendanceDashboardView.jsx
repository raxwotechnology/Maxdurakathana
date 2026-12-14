'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Clock, Coffee, LogOut, LogIn, FileSpreadsheet, FileText, Calendar,
  CheckCircle, AlertTriangle, UserCheck, ShieldAlert, Search, X
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

export const EmployeeQuickCheckInCard = ({
  user,
  searchableEmployees = [],
  myRecords = [],
  teamRecords = [],
  onQuickCheckIn,
  onQuickCheckOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isManagerOrAdmin =
    ['admin', 'manager'].includes(user?.role) || Boolean(user?.isSuperAdmin);

  // Build normalized list of employees allowed to be searched
  const employeeList = useMemo(() => {
    const rawList =
      searchableEmployees && searchableEmployees.length > 0
        ? searchableEmployees
        : user
        ? [user]
        : [];
    const seen = new Set();
    return rawList.filter((emp) => {
      const id = String(emp?._id || emp?.id || '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [searchableEmployees, user]);

  // Filter employees matching search query
  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return employeeList;
    return employeeList.filter(
      (emp) =>
        (emp.name || '').toLowerCase().includes(q) ||
        (emp.role || '').toLowerCase().includes(q) ||
        (emp.department || '').toLowerCase().includes(q) ||
        (emp.email || '').toLowerCase().includes(q)
    );
  }, [employeeList, searchQuery]);

  // Helper to get today's attendance record for a given employee ID
  const getTodayRecordForEmployee = (empId) => {
    if (!empId) return null;
    const todayStr = new Date().toDateString();
    const targetIdStr = String(empId);
    const currentUserIdStr = String(user?._id || user?.id || '');

    // Check teamRecords first
    const fromTeam = (teamRecords || []).find((r) => {
      const rEmpId = String(r.employeeId?._id || r.employeeId || '');
      return rEmpId === targetIdStr && new Date(r.date).toDateString() === todayStr;
    });
    if (fromTeam) return fromTeam;

    // Fallback to myRecords if checking self
    if (targetIdStr === currentUserIdStr) {
      return (myRecords || []).find((r) => new Date(r.date).toDateString() === todayStr) || null;
    }
    return null;
  };

  const selectedEmployee = useMemo(() => {
    if (!selectedEmpId) return null;
    return employeeList.find((e) => String(e._id || e.id) === String(selectedEmpId)) || null;
  }, [employeeList, selectedEmpId]);

  const selectedTodayRecord = useMemo(() => {
    if (!selectedEmployee) return null;
    return getTodayRecordForEmployee(selectedEmployee._id || selectedEmployee.id);
  }, [selectedEmployee, teamRecords, myRecords, user]);

  const handleSelectEmployee = (emp) => {
    const id = emp._id || emp.id;
    setSelectedEmpId(id);
    setSearchQuery(emp.name || '');
    setDropdownOpen(false);
  };

  const handleClearSelection = () => {
    setSelectedEmpId(null);
    setSearchQuery('');
    setDropdownOpen(false);
  };

  const handleCheckInClick = async () => {
    if (!selectedEmployee || submitting || !onQuickCheckIn) return;
    try {
      setSubmitting(true);
      await onQuickCheckIn(selectedEmployee._id || selectedEmployee.id);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOutClick = async () => {
    if (!selectedEmployee || submitting || !onQuickCheckOut) return;
    try {
      setSubmitting(true);
      await onQuickCheckOut(selectedEmployee._id || selectedEmployee.id);
    } finally {
      setSubmitting(false);
    }
  };

  const hasCheckedIn = Boolean(selectedTodayRecord?.checkIn);
  const hasCheckedOut = Boolean(selectedTodayRecord?.checkOut);

  return (
    <div className="ds-card" style={{ overflow: 'visible' }}>
      <div className="ds-card-header">
        <div>
          <h3 className="ds-card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <UserCheck size={17} className="text-blue-600" />
            <span>
              {isManagerOrAdmin
                ? 'Employee Search — Quick Check-In / Check-Out'
                : 'Search Your Name — Quick Check-In / Check-Out'}
            </span>
          </h3>
          <p className="text-xs font-semibold text-slate-500 m-0 mt-0.5">
            {isManagerOrAdmin
              ? 'Search any employee by name, click their name, and mark their Check-In or Check-Out (syncs live with their dashboard).'
              : 'Search and click your name below to access your Check-In and Check-Out option.'}
          </p>
        </div>
        <span className="ds-badge ds-badge-blue">
          {isManagerOrAdmin ? `${employeeList.length} Staff Available` : 'Self Check-In / Out'}
        </span>
      </div>

      <div className="ds-card-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Search Input Bar */}
        <div style={{ position: 'relative' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={16}
              className="text-slate-400"
              style={{ position: 'absolute', left: '0.875rem', pointerEvents: 'none' }}
            />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setDropdownOpen(true);
                if (!e.target.value.trim()) {
                  setSelectedEmpId(null);
                }
              }}
              placeholder={
                isManagerOrAdmin
                  ? 'Search employee name, role, or department (e.g. Dineth, Cashier)...'
                  : `Search your name (${user?.name || 'Employee'}) to Check In / Check Out...`
              }
              className="ds-input"
              style={{ paddingLeft: '2.5rem', paddingRight: '2.5rem' }}
            />
            {(searchQuery || selectedEmpId) && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-slate-400 hover:text-slate-600 bg-transparent border-0 cursor-pointer"
                style={{ position: 'absolute', right: '0.75rem', display: 'flex', alignItems: 'center' }}
                title="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* Search Results Dropdown */}
          {dropdownOpen && (
            <div
              className="bg-white border border-slate-200 rounded-xl shadow-lg"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                zIndex: 40,
                maxHeight: '240px',
                overflowY: 'auto',
              }}
            >
              {filteredEmployees.length === 0 ? (
                <div className="p-3.5 text-xs font-semibold text-slate-500 text-center">
                  No matching employee found.
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const empId = emp._id || emp.id;
                  const empRec = getTodayRecordForEmployee(empId);
                  const empIn = Boolean(empRec?.checkIn);
                  const empOut = Boolean(empRec?.checkOut);
                  const isSelected = String(selectedEmpId) === String(empId);

                  return (
                    <button
                      key={empId}
                      type="button"
                      onClick={() => handleSelectEmployee(emp)}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors border-0 border-b border-slate-100 last:border-b-0 cursor-pointer ${
                        isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 font-bold text-xs flex items-center justify-center shrink-0">
                          {(emp.name || 'E').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 m-0 truncate">
                            {emp.name}
                          </p>
                          <p className="text-[11px] font-semibold text-slate-500 m-0 capitalize">
                            {emp.role || 'Employee'}
                            {emp.department ? ` · ${emp.department}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {empOut ? (
                          <span className="ds-badge ds-badge-blue">
                            Out at{' '}
                            {new Date(empRec.checkOut).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        ) : empIn ? (
                          <span className="ds-badge ds-badge-green">
                            In at{' '}
                            {new Date(empRec.checkIn).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        ) : (
                          <span className="ds-badge ds-badge-slate">Not Checked In</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Selected Employee Action Card */}
        {selectedEmployee && (
          <div className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fade-in">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shrink-0 shadow-xs">
                {(selectedEmployee.name || 'E').charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 m-0">
                    {selectedEmployee.name}
                  </h4>
                  <span className="ds-badge ds-badge-slate capitalize">
                    {selectedEmployee.role || 'Employee'}
                  </span>
                </div>
                <div className="flex items-center gap-3 flex-wrap mt-1 text-xs font-semibold text-slate-600">
                  <span>
                    Check-In:{' '}
                    <strong className="text-slate-900">
                      {hasCheckedIn
                        ? new Date(selectedTodayRecord.checkIn).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Check-Out:{' '}
                    <strong className="text-slate-900">
                      {hasCheckedOut
                        ? new Date(selectedTodayRecord.checkOut).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </strong>
                  </span>
                  {selectedTodayRecord?.hoursWorked > 0 && (
                    <>
                      <span>·</span>
                      <span>
                        Worked:{' '}
                        <strong className="text-blue-600">
                          {selectedTodayRecord.hoursWorked.toFixed(1)}h
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Strict Check-In / Check-Out Action Area */}
            <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
              {!hasCheckedIn ? (
                /* Not Checked In -> Show ONLY Check In button */
                <button
                  type="button"
                  onClick={handleCheckInClick}
                  disabled={submitting}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer border-0 w-full sm:w-auto"
                >
                  <LogIn size={15} />
                  <span>{submitting ? 'Checking In...' : `Check In ${selectedEmployee.name.split(' ')[0]}`}</span>
                </button>
              ) : !hasCheckedOut ? (
                /* Already Checked In -> Show ONLY Check Out button */
                <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto justify-end">
                  <span className="ds-badge ds-badge-green">
                    Checked In at{' '}
                    {new Date(selectedTodayRecord.checkIn).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={handleCheckOutClick}
                    disabled={submitting}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer border-0"
                  >
                    <LogOut size={15} />
                    <span>{submitting ? 'Checking Out...' : `Check Out ${selectedEmployee.name.split(' ')[0]}`}</span>
                  </button>
                </div>
              ) : (
                /* Already Checked Out Today -> Show Completed Badge */
                <span className="ds-badge ds-badge-blue" style={{ padding: '0.45rem 0.85rem' }}>
                  <CheckCircle size={13} />
                  <span>
                    Completed Today (In:{' '}
                    {new Date(selectedTodayRecord.checkIn).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · Out:{' '}
                    {new Date(selectedTodayRecord.checkOut).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    )
                  </span>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const AttendanceDashboardView = ({
  user,
  records = [],
  teamRecords = [],
  searchableEmployees = [],
  loading = false,
  month,
  year,
  onMonthChange,
  onYearChange,
  onCheckIn,
  onCheckOut,
  onQuickCheckIn,
  onQuickCheckOut,
  onStartBreak,
  onEndBreak,
  onMarkAttendanceModal,
  onExportExcel,
  onExportPDF,
  activeBreak,
}) => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [actionLoading, setActionLoading] = useState(false);

  // Live timer tick every 1 second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Today's attendance record
  const todayRecord = useMemo(() => {
    const todayStr = new Date().toDateString();
    return records.find((r) => new Date(r.date).toDateString() === todayStr);
  }, [records]);

  // Is clocked in, on break, clocked out
  const isClockedIn = Boolean(todayRecord?.checkIn && !todayRecord?.checkOut);
  const isOnBreak = Boolean(activeBreak || todayRecord?.breakStart);
  const isClockedOut = Boolean(todayRecord?.checkOut);

  // Worked today time string calculation
  const workedTodayStr = useMemo(() => {
    if (!todayRecord?.checkIn) return 'Not Clocked In Yet';
    const checkInMs = new Date(todayRecord.checkIn).getTime();
    const endMs = todayRecord.checkOut ? new Date(todayRecord.checkOut).getTime() : currentTime.getTime();
    const breakMs = (todayRecord.breakMinutes || 0) * 60 * 1000;
    const diffMs = Math.max(0, endMs - checkInMs - breakMs);
    const hrs = Math.floor(diffMs / (1000 * 60 * 60));
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `Worked today: ${hrs}h ${mins}m`;
  }, [todayRecord, currentTime]);

  // Monthly summary stats
  const summary = useMemo(() => {
    let present = 0;
    let halfDays = 0;
    let leavesTaken = 0;
    let absent = 0;
    let totalHours = 0;

    records.forEach((r) => {
      const st = (r.status || '').toLowerCase();
      if (st === 'present' || st === 'late') present++;
      else if (st === 'half-day') halfDays++;
      else if (st === 'leave') leavesTaken++;
      else if (st === 'absent') absent++;

      totalHours += r.hoursWorked || 0;
    });

    return { present, halfDays, leavesTaken, absent, totalHours };
  }, [records]);

  // Bar chart dataset
  const chartData = useMemo(() => {
    const byDay = {};
    records.forEach((r) => {
      const dayNum = new Date(r.date).getDate();
      const key = String(dayNum);
      if (!byDay[key]) {
        byDay[key] = { name: key, Present: 0, 'Half Day': 0, Late: 0, Absent: 0 };
      }
      const st = (r.status || '').toLowerCase();
      if (st === 'present') byDay[key].Present = 1;
      else if (st === 'half-day') byDay[key]['Half Day'] = 1;
      else if (st === 'late') byDay[key].Late = 1;
      else if (st === 'absent') byDay[key].Absent = 1;
    });
    return Object.values(byDay).sort((a, b) => Number(a.name) - Number(b.name));
  }, [records]);

  const handleAction = async (actionFn) => {
    if (!actionFn || actionLoading) return;
    try {
      setActionLoading(true);
      await actionFn();
    } finally {
      setActionLoading(false);
    }
  };

  const formattedDate = currentTime.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).toUpperCase();

  const formattedClock = currentTime.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // Fallback handlers if parent didn't pass dedicated onQuickCheckIn/Out
  const effectiveQuickCheckIn = onQuickCheckIn || (() => onCheckIn && onCheckIn());
  const effectiveQuickCheckOut = onQuickCheckOut || (() => onCheckOut && onCheckOut());

  return (
    <div className="space-y-6 animate-fade-in font-sans">
      {/* Top Header Title & Export Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight m-0">My Attendance</h1>
          <p className="text-xs sm:text-sm font-semibold text-slate-500 m-0 mt-1">Track your daily attendance and monthly summary.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {onMarkAttendanceModal && (
            <button
              onClick={onMarkAttendanceModal}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-sm transition-all flex items-center gap-2 border-0 cursor-pointer"
            >
              <Clock size={15} /> Mark Attendance
            </button>
          )}
          {onExportExcel && (
            <button
              onClick={onExportExcel}
              className="bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-bold px-3.5 py-2.5 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={15} /> Excel
            </button>
          )}
          {onExportPDF && (
            <button
              onClick={onExportPDF}
              className="bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-bold px-3.5 py-2.5 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <FileText size={15} /> PDF
            </button>
          )}
        </div>
      </div>

      {/* Employee Search & Quick Check-In / Check-Out Card (shown here for Employees; for Admin/Manager it is in Team Records tab) */}
      {!(['admin', 'manager'].includes(user?.role) || user?.isSuperAdmin) && (
        <EmployeeQuickCheckInCard
          user={user}
          searchableEmployees={searchableEmployees}
          myRecords={records}
          teamRecords={teamRecords}
          onQuickCheckIn={effectiveQuickCheckIn}
          onQuickCheckOut={effectiveQuickCheckOut}
        />
      )}

      {/* Real-time Clock Hero Card */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-1">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider m-0">{formattedDate}</p>
          <div className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight m-0">{formattedClock}</div>
          <p className="text-xs font-bold text-slate-500 m-0 pt-1 flex items-center gap-1.5">
            <Clock size={14} className="text-blue-600" />
            <span>{workedTodayStr}</span>
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-3 w-full md:w-auto">
          {/* Status Indicator Pill */}
          <div className="flex items-center gap-2">
            {isOnBreak ? (
              <span className="inline-flex items-center gap-2 bg-amber-50 text-amber-700 border border-amber-200 px-3.5 py-1.5 rounded-full text-xs font-bold shadow-xs">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" /> On Break
              </span>
            ) : isClockedIn ? (
              <span className="inline-flex items-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 px-3.5 py-1.5 rounded-full text-xs font-bold shadow-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                In at {new Date(todayRecord.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            ) : isClockedOut ? (
              <span className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 border border-blue-200 px-3.5 py-1.5 rounded-full text-xs font-bold">
                <CheckCircle size={13} />
                <span>
                  In: {new Date(todayRecord.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  Out: {new Date(todayRecord.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 bg-slate-100 text-slate-500 border border-slate-200 px-3.5 py-1.5 rounded-full text-xs font-bold">
                <span className="w-2 h-2 rounded-full bg-slate-400" /> Not Clocked In
              </span>
            )}
          </div>

          {/* Clocking Action Buttons */}
          <div className="flex items-center gap-3 w-full sm:w-auto">
            {/* Start / End Break Button */}
            {isClockedIn && !isClockedOut && (
              <button
                onClick={() => handleAction(isOnBreak ? onEndBreak : onStartBreak)}
                disabled={actionLoading}
                className={`px-4 py-2.5 rounded-xl font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer border ${
                  isOnBreak
                    ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 font-bold'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-200'
                }`}
              >
                <Coffee size={14} />
                <span>{isOnBreak ? 'End Break' : 'Start Break'}</span>
              </button>
            )}

            {/* Strict Clock In / Clock Out Visibility */}
            {!todayRecord?.checkIn ? (
              <button
                onClick={() => handleAction(onCheckIn)}
                disabled={actionLoading}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-[0_4px_16px_rgba(37,99,235,0.35)] flex items-center justify-center gap-2 cursor-pointer border-0"
              >
                <LogIn size={15} />
                <span>Clock In</span>
              </button>
            ) : !todayRecord?.checkOut ? (
              <button
                onClick={() => handleAction(onCheckOut)}
                disabled={actionLoading}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer border-0"
              >
                <LogOut size={15} />
                <span>Clock Out</span>
              </button>
            ) : (
              <span className="ds-badge ds-badge-slate" style={{ padding: '0.5rem 0.9rem' }}>
                Clocked Out Today
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 5 Summary Stat Cards matching enterprise reference card format */}
      <div className="ds-stats">
        {/* PRESENT */}
        <div className="ds-stat">
          <div className="ds-stat-top">
            <div className="ds-stat-icon" style={{ background: '#f0fdf4', color: '#15803d' }}>
              <CheckCircle size={18} />
            </div>
            <span className="ds-stat-change up">Present</span>
          </div>
          <div className="ds-stat-bottom">
            <p className="ds-stat-label">Present Days</p>
            <p className="ds-stat-value text-emerald-600">{summary.present}</p>
          </div>
        </div>

        {/* HALF DAYS */}
        <div className="ds-stat">
          <div className="ds-stat-top">
            <div className="ds-stat-icon" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
              <Clock size={18} />
            </div>
            <span className="ds-stat-change blue">Half Day</span>
          </div>
          <div className="ds-stat-bottom">
            <p className="ds-stat-label">Half Days</p>
            <p className="ds-stat-value text-blue-600">{summary.halfDays}</p>
          </div>
        </div>

        {/* LEAVES TAKEN */}
        <div className="ds-stat">
          <div className="ds-stat-top">
            <div className="ds-stat-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
              <Calendar size={18} />
            </div>
            <span className="ds-stat-change neu">Leave</span>
          </div>
          <div className="ds-stat-bottom">
            <p className="ds-stat-label">Leaves Taken</p>
            <p className="ds-stat-value text-purple-600">{summary.leavesTaken}</p>
          </div>
        </div>

        {/* ABSENT */}
        <div className="ds-stat">
          <div className="ds-stat-top">
            <div className="ds-stat-icon" style={{ background: '#fff1f2', color: '#be123c' }}>
              <ShieldAlert size={18} />
            </div>
            <span className="ds-stat-change down">Absent</span>
          </div>
          <div className="ds-stat-bottom">
            <p className="ds-stat-label">Absent Days</p>
            <p className="ds-stat-value text-rose-600">{summary.absent}</p>
          </div>
        </div>

        {/* TOTAL HOURS */}
        <div className="ds-stat">
          <div className="ds-stat-top">
            <div className="ds-stat-icon" style={{ background: '#f8fafc', color: '#334155' }}>
              <Clock size={18} />
            </div>
            <span className="ds-stat-change neu">Logged</span>
          </div>
          <div className="ds-stat-bottom">
            <p className="ds-stat-label">Total Hours</p>
            <p className="ds-stat-value">{summary.totalHours.toFixed(1)}h</p>
          </div>
        </div>
      </div>

      {/* Month & Year Filter Bar */}
      <div className="ds-card" style={{ padding: '0.875rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Calendar size={16} className="text-slate-400" />
            <span className="ds-label" style={{ margin: 0 }}>Month</span>
            <select
              value={month}
              onChange={(e) => onMonthChange(Number(e.target.value))}
              className="ds-input ds-select"
              style={{ width: 'auto', minWidth: '150px' }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {new Date(2000, i).toLocaleString('en-US', { month: 'long' })}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="ds-label" style={{ margin: 0 }}>Year</span>
            <input
              type="number"
              value={year}
              onChange={(e) => onYearChange(Number(e.target.value))}
              className="ds-input"
              style={{ width: '90px' }}
            />
          </div>
        </div>
      </div>

      {/* Monthly Attendance Trend Chart */}
      <div className="ds-card">
        <div className="ds-card-header">
          <h3 className="ds-card-title">Monthly Attendance Trend</h3>
          <span className="ds-badge ds-badge-slate">{records.length} Recorded Days</span>
        </div>
        <div className="ds-card-body">
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b', fontWeight: '700' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b', fontWeight: '700' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }} />
                <Legend wrapperStyle={{ paddingTop: '15px', fontSize: '10px', fontWeight: '700', textTransform: 'uppercase', color: '#64748b' }} iconType="circle" />
                <Bar dataKey="Present" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="Half Day" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="Late" fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="Absent" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Daily Records Table */}
      <div className="ds-card">
        <div className="ds-card-header">
          <h3 className="ds-card-title">Attendance History Records</h3>
          <span className="ds-badge ds-badge-slate">{records.length} Entries</span>
        </div>

        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'center' }}>Marked By</th>
                <th style={{ textAlign: 'center' }}>Clock In</th>
                <th style={{ textAlign: 'center' }}>Clock Out</th>
                <th style={{ textAlign: 'center' }}>Break</th>
                <th style={{ textAlign: 'right' }}>Worked</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem' }}>
                    <div className="ds-loading"><div className="ds-spinner" /></div>
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--ds-text-muted)' }}>
                    No attendance records found for this period.
                  </td>
                </tr>
              ) : (
                records.map((r, idx) => {
                  const dateObj = new Date(r.date);
                  const dateFormatted = dateObj.toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  });

                  const st = (r.status || 'present').toLowerCase();
                  let badgeClass = 'ds-badge ds-badge-green';
                  if (st === 'half-day') badgeClass = 'ds-badge ds-badge-blue';
                  else if (st === 'late') badgeClass = 'ds-badge ds-badge-amber';
                  else if (st === 'leave') badgeClass = 'ds-badge ds-badge-violet';
                  else if (st === 'absent') badgeClass = 'ds-badge ds-badge-red';

                  const checkInFormatted = r.checkIn
                    ? new Date(r.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—';

                  const checkOutFormatted = r.checkOut
                    ? new Date(r.checkOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—';

                  const breakStr = r.breakMinutes > 0 ? `${r.breakMinutes}m` : '—';
                  const workedStr = r.hoursWorked > 0 ? `${r.hoursWorked.toFixed(1)}h` : '—';

                  // Determine Marked By info (Admin, Manager, or You/Self)
                  const markedByObj = r.markedBy;
                  const currentUserId = user?._id ? String(user._id) : '';
                  const targetEmployeeId = r.employeeId?._id ? String(r.employeeId._id) : (r.employeeId ? String(r.employeeId) : '');
                  const markedById = markedByObj?._id ? String(markedByObj._id) : (markedByObj ? String(markedByObj) : '');
                  const markerRole = (markedByObj?.role || '').toLowerCase();
                  const notesText = (r.notes || '').toLowerCase();

                  let markerLabel = 'Self';
                  let markerBadgeClass = 'ds-badge ds-badge-slate';

                  if (markerRole === 'admin' || notesText.includes('admin') || (!markedById && notesText.includes('checked in by admin'))) {
                    markerLabel = 'Admin';
                    markerBadgeClass = 'ds-badge ds-badge-blue';
                    if (markedByObj?.name && markedByObj.name !== 'Admin') {
                      markerLabel = `Admin (${markedByObj.name.split(' ')[0]})`;
                    }
                  } else if (markerRole === 'manager' || notesText.includes('manager')) {
                    markerLabel = 'Manager';
                    markerBadgeClass = 'ds-badge ds-badge-amber';
                    if (markedByObj?.name) {
                      markerLabel = `Manager (${markedByObj.name.split(' ')[0]})`;
                    }
                  } else if (markedById && currentUserId && markedById === currentUserId) {
                    markerLabel = 'You';
                    markerBadgeClass = 'ds-badge ds-badge-teal';
                  } else if (markedById && targetEmployeeId && markedById === targetEmployeeId) {
                    markerLabel = 'You';
                    markerBadgeClass = 'ds-badge ds-badge-teal';
                  } else if (markedByObj?.name) {
                    markerLabel = markedByObj.name.split(' ')[0];
                  }

                  return (
                    <tr key={r._id || idx}>
                      <td style={{ fontWeight: 600 }}>{dateFormatted}</td>
                      <td>
                        <span className={badgeClass}>
                          {r.status || 'Present'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={markerBadgeClass} title={r.notes || `Marked by ${markerLabel}`}>
                          {markerLabel}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 500 }}>{checkInFormatted}</td>
                      <td style={{ textAlign: 'center', fontWeight: 500 }}>{checkOutFormatted}</td>
                      <td style={{ textAlign: 'center', color: 'var(--ds-text-muted)' }}>{breakStr}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{workedStr}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AttendanceDashboardView;
