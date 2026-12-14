'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Download, FileText, FileSpreadsheet, Filter, Clock, CheckCircle, X, Users, UserCheck, LogIn, LogOut } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import EmployeeSelector from '../../components/EmployeeSelector';
import { getAttendanceReport, getEmployees, adminMarkAttendance, checkIn, checkOut, startBreak, endBreak, getMyAttendance, getActiveBreak } from '../../services/api';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { toast } from 'react-toastify';
import { managerNavGroups as navItems } from './managerNavItems';
import useAuthStore from '../../store/authStore';
import AttendanceDashboardView, { EmployeeQuickCheckInCard } from '../../components/AttendanceDashboardView';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const now = new Date();

const ManagerAttendance = () => {
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState('my-attendance'); // 'my-attendance' | 'team-report'
  const [records, setRecords] = useState([]);
  const [myRecords, setMyRecords] = useState([]);
  const [activeBreak, setActiveBreak] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [selectedRole, setSelectedRole] = useState('All');
  const [selectedDepartment, setSelectedDepartment] = useState('All');

  const [showAttModal, setShowAttModal] = useState(false);
  const [attForm, setAttForm] = useState({ employeeId: '', date: new Date().toISOString().split('T')[0], checkInTime: '09:00', checkOutTime: '17:00', status: 'present', notes: '' });
  const [modalClock, setModalClock] = useState(new Date());
  const [modalSubmitting, setModalSubmitting] = useState(false);

  useEffect(() => {
    if (!showAttModal) return;
    setModalClock(new Date());
    const t = setInterval(() => setModalClock(new Date()), 1000);
    return () => clearInterval(t);
  }, [showAttModal]);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [attRes, empRes, myAttRes, activeBrkRes] = await Promise.all([
        getAttendanceReport({ month, year }),
        getEmployees(),
        getMyAttendance({ month, year }),
        getActiveBreak().catch(() => ({ data: null })),
      ]);
      setRecords(attRes.data || []);
      setEmployees(empRes.data || []);
      setMyRecords(myAttRes.data || []);
      setActiveBreak(activeBrkRes?.data || null);
    } catch (err) {
      if (!silent) toast.error('Failed to load attendance');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    fetchData(false);
    const interval = setInterval(() => fetchData(true), 15000);
    const handleFocus = () => fetchData(true);
    window.addEventListener('focus', handleFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchData]);

  const searchableEmployees = useMemo(() => {
    const raw = [...(user ? [user] : []), ...employees];
    const seen = new Set();
    return raw.filter((e) => {
      const id = String(e?._id || e?.id || '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [user, employees]);

  const handleCheckInAction = async () => {
    try {
      await checkIn();
      toast.success('Successfully Clocked In!');
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Clock In');
    }
  };

  const handleCheckOutAction = async () => {
    try {
      await checkOut();
      toast.success('Successfully Clocked Out!');
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Clock Out');
    }
  };

  const handleQuickCheckIn = async (empId) => {
    try {
      await checkIn(empId);
      const targetEmp = searchableEmployees.find((e) => String(e._id || e.id) === String(empId));
      toast.success(`Checked In ${targetEmp?.name || 'Employee'}!`);
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Check In');
    }
  };

  const handleQuickCheckOut = async (empId) => {
    try {
      await checkOut(empId);
      const targetEmp = searchableEmployees.find((e) => String(e._id || e.id) === String(empId));
      toast.success(`Checked Out ${targetEmp?.name || 'Employee'}!`);
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Check Out');
    }
  };

  const handleStartBreakAction = async () => {
    try {
      const res = await startBreak();
      setActiveBreak(res.data || true);
      toast.info('Break Started');
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to start break');
    }
  };

  const handleEndBreakAction = async () => {
    try {
      await endBreak();
      setActiveBreak(null);
      toast.success('Break Ended');
      fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to end break');
    }
  };

  const modalSelectedEmployee = useMemo(() => {
    if (!attForm.employeeId) return null;
    return searchableEmployees.find((e) => String(e._id || e.id) === String(attForm.employeeId)) || null;
  }, [attForm.employeeId, searchableEmployees]);

  const modalTodayRecord = useMemo(() => {
    if (!attForm.employeeId) return null;
    const todayStr = new Date().toISOString().split('T')[0];
    return records.find((r) => {
      const empId = String(r.employee?._id || r.employee || '');
      const recDate = r.date ? new Date(r.date).toISOString().split('T')[0] : '';
      return empId === String(attForm.employeeId) && recDate === todayStr;
    }) || null;
  }, [attForm.employeeId, records]);

  const handleModalCheckIn = async () => {
    if (!attForm.employeeId) return toast.error('Please select an employee');
    setModalSubmitting(true);
    try {
      await checkIn(attForm.employeeId, attForm.notes);
      toast.success(`Checked In ${modalSelectedEmployee?.name || 'Employee'}! Notification sent.`);
      await fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Check In');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleModalCheckOut = async () => {
    if (!attForm.employeeId) return toast.error('Please select an employee');
    setModalSubmitting(true);
    try {
      await checkOut(attForm.employeeId, attForm.notes);
      toast.success(`Checked Out ${modalSelectedEmployee?.name || 'Employee'}! Notification sent.`);
      await fetchData(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to Check Out');
    } finally {
      setModalSubmitting(false);
    }
  };

  const departments = useMemo(() => {
    const deps = new Set(employees.map(e => e.employeeInfo?.department).filter(Boolean));
    return ['All', ...Array.from(deps)];
  }, [employees]);

  const roles = useMemo(() => {
    const rs = new Set(employees.map(e => e.role).filter(Boolean));
    return ['All', ...Array.from(rs)];
  }, [employees]);

  const summaryData = useMemo(() => {
    const todayStr = new Date().toDateString();
    const byEmployee = {};
    employees.forEach(e => {
      byEmployee[e._id] = {
        name: e.name,
        role: e.role || '',
        department: e.employeeInfo?.department || '',
        present: 0, absent: 0, leave: 0, late: 0, totalHours: 0, overtime: 0,
        todayCheckIn: null,
        todayCheckOut: null,
      };
    });

    records.forEach(r => {
      const id = r.employeeId?._id || r.employeeId;
      if (!byEmployee[id]) {
        byEmployee[id] = {
          name: r.employeeId?.name || 'Unknown',
          role: r.employeeId?.role || '',
          department: '',
          present: 0, absent: 0, leave: 0, late: 0, totalHours: 0, overtime: 0,
          todayCheckIn: null,
          todayCheckOut: null,
        };
      }
      if (r.status === 'present' || r.status === 'late' || r.status === 'half-day') {
        byEmployee[id].present++;
        byEmployee[id].totalHours += r.hoursWorked || 0;
        byEmployee[id].overtime += r.overtime || 0;
      } else if (r.status === 'leave') byEmployee[id].leave++;
      else if (r.status === 'absent') byEmployee[id].absent++;
      if (r.checkIn) {
        const h = new Date(r.checkIn).getHours();
        if (h >= 9) byEmployee[id].late++;
      }
      if (new Date(r.date).toDateString() === todayStr) {
        byEmployee[id].todayCheckIn = r.checkIn || null;
        byEmployee[id].todayCheckOut = r.checkOut || null;
      }
    });

    return Object.entries(byEmployee)
      .map(([id, d]) => ({ ...d, id }))
      .filter(e => (selectedRole === 'All' || e.role === selectedRole) && (selectedDepartment === 'All' || e.department === selectedDepartment))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [records, employees, selectedRole, selectedDepartment]);

  const exportExcel = () => {
    const rows = summaryData.map((e) => ({
      Employee: e.name,
      Role: e.role,
      Department: e.department,
      'Today Check-In': e.todayCheckIn ? new Date(e.todayCheckIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
      'Today Check-Out': e.todayCheckOut ? new Date(e.todayCheckOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
      Present: e.present,
      Leave: e.leave,
      Absent: e.absent,
      Late: e.late,
      'Hours Worked': e.totalHours.toFixed(1),
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Team Attendance');
    XLSX.writeFile(workbook, `manager_team_attendance_${month}_${year}.xlsx`);
    toast.success('Excel downloaded');
  };

  const exportPDF = () => {
    const doc = new jsPDF();
    doc.text(`Manager Team Attendance - ${month}/${year}`, 14, 15);
    autoTable(doc, {
      head: [['Employee', 'Role', 'Today In', 'Today Out', 'Present', 'Leave', 'Absent', 'Late', 'Hours']],
      body: summaryData.map((e) => [
        e.name,
        e.role,
        e.todayCheckIn ? new Date(e.todayCheckIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
        e.todayCheckOut ? new Date(e.todayCheckOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—',
        e.present,
        e.leave,
        e.absent,
        e.late,
        `${e.totalHours.toFixed(1)}h`
      ]),
      startY: 25,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [37, 99, 235] },
    });
    doc.save(`manager_team_attendance_${month}_${year}.pdf`);
    toast.success('PDF downloaded');
  };

  const totalPresent = summaryData.reduce((sum, curr) => sum + curr.present, 0);
  const totalAbsent = summaryData.reduce((sum, curr) => sum + curr.absent, 0);
  const totalLate = summaryData.reduce((sum, curr) => sum + curr.late, 0);

  return (
    <DashboardLayout navItems={navItems} title="Manager Portal">
      <div className="ds-page">
        <div className="ds-page-header">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon">
              <Clock size={20} strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="ds-page-title">Team Attendance</h1>
              <p className="ds-page-subtitle">Manage and view team attendance records</p>
            </div>
          </div>
        </div>

        <div className="flex border-b border-slate-200 gap-4 mb-6">
          <button
            onClick={() => setActiveTab('my-attendance')}
            className={`py-3 px-4 text-xs font-bold uppercase tracking-wider transition-all border-b-2 cursor-pointer border-x-0 border-t-0 bg-transparent ${
              activeTab === 'my-attendance'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            <UserCheck size={15} className="inline mr-2" /> My Attendance
          </button>
          <button
            onClick={() => setActiveTab('team-report')}
            className={`py-3 px-4 text-xs font-bold uppercase tracking-wider transition-all border-b-2 cursor-pointer border-x-0 border-t-0 bg-transparent ${
              activeTab === 'team-report'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            <Users size={15} className="inline mr-2" /> Team Summary ({employees.length})
          </button>
        </div>

        {activeTab === 'my-attendance' ? (
          <AttendanceDashboardView
            user={user}
            records={myRecords}
            teamRecords={records}
            searchableEmployees={searchableEmployees}
            activeBreak={activeBreak}
            loading={loading}
            month={month}
            year={year}
            onMonthChange={setMonth}
            onYearChange={setYear}
            onCheckIn={handleCheckInAction}
            onCheckOut={handleCheckOutAction}
            onQuickCheckIn={handleQuickCheckIn}
            onQuickCheckOut={handleQuickCheckOut}
            onStartBreak={handleStartBreakAction}
            onEndBreak={handleEndBreakAction}
            onMarkAttendanceModal={() => setShowAttModal(true)}
            onExportExcel={exportExcel}
            onExportPDF={exportPDF}
          />
        ) : (
          <div className="space-y-6">
            {/* Employee Search & Quick Check-In / Check-Out on Team Summary Tab */}
            <EmployeeQuickCheckInCard
              user={user}
              searchableEmployees={searchableEmployees}
              myRecords={myRecords}
              teamRecords={records}
              onQuickCheckIn={handleQuickCheckIn}
              onQuickCheckOut={handleQuickCheckOut}
            />

            <div className="ds-stats">
              <div className="ds-stat">
                <div className="ds-stat-top">
                  <div className="ds-stat-icon" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                    <Users size={18} />
                  </div>
                  <span className="ds-stat-change blue">Team</span>
                </div>
                <div className="ds-stat-bottom">
                  <p className="ds-stat-label">Total Staff</p>
                  <p className="ds-stat-value">{summaryData.length}</p>
                </div>
              </div>

              <div className="ds-stat">
                <div className="ds-stat-top">
                  <div className="ds-stat-icon" style={{ background: '#f0fdf4', color: '#15803d' }}>
                    <CheckCircle size={18} />
                  </div>
                  <span className="ds-stat-change up">Present</span>
                </div>
                <div className="ds-stat-bottom">
                  <p className="ds-stat-label">Total Present</p>
                  <p className="ds-stat-value text-emerald-600">{totalPresent}</p>
                </div>
              </div>

              <div className="ds-stat">
                <div className="ds-stat-top">
                  <div className="ds-stat-icon" style={{ background: '#fff1f2', color: '#be123c' }}>
                    <X size={18} />
                  </div>
                  <span className="ds-stat-change down">Absent</span>
                </div>
                <div className="ds-stat-bottom">
                  <p className="ds-stat-label">Total Absent</p>
                  <p className="ds-stat-value text-rose-600">{totalAbsent}</p>
                </div>
              </div>

              <div className="ds-stat">
                <div className="ds-stat-top">
                  <div className="ds-stat-icon" style={{ background: '#fffbeb', color: '#b45309' }}>
                    <Clock size={18} />
                  </div>
                  <span className="ds-stat-change amber">Late</span>
                </div>
                <div className="ds-stat-bottom">
                  <p className="ds-stat-label">Total Late</p>
                  <p className="ds-stat-value text-amber-600">{totalLate}</p>
                </div>
              </div>
            </div>

            {/* Filters */}
            <div className="ds-card">
              <div className="ds-filter-bar">
                <div className="ds-form-group">
                  <label className="ds-label">Month</label>
                  <select value={month} onChange={e => setMonth(Number(e.target.value))} className="ds-select">
                    {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2000, i).toLocaleString('en', { month: 'long' })}</option>)}
                  </select>
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Year</label>
                  <input type="number" value={year} onChange={e => setYear(Number(e.target.value))} className="ds-input w-24" />
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Department</label>
                  <select value={selectedDepartment} onChange={e => setSelectedDepartment(e.target.value)} className="ds-select">
                    {departments.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Role</label>
                  <select value={selectedRole} onChange={e => setSelectedRole(e.target.value)} className="ds-select">
                    {roles.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* Summary Table */}
            <div className="ds-card">
              <div className="ds-card-header">
                <h3 className="ds-card-title">Employee Team Performance</h3>
                <div className="flex items-center gap-2">
                  <button onClick={() => setShowAttModal(true)} className="ds-btn ds-btn-primary ds-btn-sm"><Clock size={14} /> Mark Attendance</button>
                  <button onClick={exportExcel} className="ds-btn ds-btn-secondary ds-btn-sm ds-btn-icon"><FileSpreadsheet size={14} /></button>
                  <button onClick={exportPDF} className="ds-btn ds-btn-secondary ds-btn-sm ds-btn-icon"><FileText size={14} /></button>
                </div>
              </div>
              <div className="ds-card-body p-0">
                <div className="ds-table-wrap">
                  <table className="ds-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Role / Dept</th>
                        <th className="text-center">Today In</th>
                        <th className="text-center">Today Out</th>
                        <th className="text-center">Present</th>
                        <th className="text-center">Leave</th>
                        <th className="text-center">Absent</th>
                        <th className="text-center">Late</th>
                        <th className="text-center">Hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summaryData.length === 0 ? (
                        <tr><td colSpan={9} className="ds-empty">No team attendance records found</td></tr>
                      ) : summaryData.map(e => (
                        <tr key={e.id}>
                          <td className="font-bold">{e.name}</td>
                          <td><span className="ds-badge ds-badge-slate">{e.role}</span></td>
                          <td className="text-center">
                            {e.todayCheckIn ? (
                              <span className="ds-badge ds-badge-green">
                                {new Date(e.todayCheckIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-slate-400">—</span>
                            )}
                          </td>
                          <td className="text-center">
                            {e.todayCheckOut ? (
                              <span className="ds-badge ds-badge-blue">
                                {new Date(e.todayCheckOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-slate-400">—</span>
                            )}
                          </td>
                          <td className="text-center"><span className="ds-badge ds-badge-green">{e.present}</span></td>
                          <td className="text-center"><span className="ds-badge ds-badge-blue">{e.leave}</span></td>
                          <td className="text-center"><span className="ds-badge ds-badge-red">{e.absent}</span></td>
                          <td className="text-center"><span className="ds-badge ds-badge-amber">{e.late}</span></td>
                          <td className="text-center font-bold text-blue-600">{e.totalHours.toFixed(1)}h</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mark Attendance Modal */}
      {showAttModal && (
        <div className="ds-modal-overlay">
          <div className="ds-modal max-w-md overflow-hidden p-0">
            <div className="relative bg-gradient-to-br from-blue-600 to-indigo-700 p-6 text-white overflow-hidden">
              <div className="absolute -right-6 -top-6 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none"></div>
              <div className="relative z-10 flex justify-between items-start">
                <div>
                  <div className="inline-flex items-center justify-center p-2 bg-white/20 rounded-xl mb-3 backdrop-blur-sm shadow-inner">
                    <Clock size={20} className="text-white" />
                  </div>
                  <h3 className="text-xl font-bold tracking-tight">Mark Attendance</h3>
                  <p className="text-blue-100 text-xs mt-1 font-medium">Real-time Check-In &amp; Check-Out with employee notification</p>
                  <div className="mt-3 inline-flex flex-col bg-white/15 backdrop-blur-md border border-white/20 rounded-xl px-3.5 py-2">
                    <span className="text-[10px] uppercase tracking-widest font-bold text-blue-100">
                      {modalClock.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                    </span>
                    <span className="text-lg font-black tracking-wider text-white font-mono">
                      {modalClock.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setShowAttModal(false)}
                  className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5 bg-slate-50/50 dark:bg-slate-900/50 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 block">
                  Search &amp; Select Employee *
                </label>
                <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200/80 dark:border-slate-700/80 p-1">
                  <EmployeeSelector
                    multiple={false}
                    employees={searchableEmployees}
                    value={attForm.employeeId ? [attForm.employeeId] : []}
                    onChange={([id]) => setAttForm({ ...attForm, employeeId: id || '' })}
                    placeholder="Search employee name or email..."
                  />
                </div>
              </div>

              {modalSelectedEmployee ? (
                <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-4 shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{modalSelectedEmployee.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                        {modalSelectedEmployee.role || 'Employee'}
                        {modalSelectedEmployee.employeeInfo?.department ? ` · ${modalSelectedEmployee.employeeInfo.department}` : ''}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                      Today ({modalClock.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60 text-center">
                    <div className="bg-slate-50 dark:bg-slate-900/60 rounded-lg p-2">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Check In</div>
                      <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {modalTodayRecord?.checkInTime
                          ? new Date(modalTodayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : '—'}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900/60 rounded-lg p-2">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Check Out</div>
                      <div className="text-xs font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                        {modalTodayRecord?.checkOutTime
                          ? new Date(modalTodayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : '—'}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900/60 rounded-lg p-2">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Worked</div>
                      <div className="text-xs font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                        {modalTodayRecord?.workedHours ? `${Number(modalTodayRecord.workedHours).toFixed(2)}h` : '0.00h'}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2">
                    {!modalTodayRecord?.checkInTime ? (
                      <button
                        type="button"
                        disabled={modalSubmitting}
                        onClick={handleModalCheckIn}
                        className="w-full py-2.5 px-4 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                      >
                        <LogIn size={16} />
                        {modalSubmitting ? 'Checking In...' : `Check In ${modalSelectedEmployee.name}`}
                      </button>
                    ) : !modalTodayRecord?.checkOutTime ? (
                      <div className="space-y-2">
                        <div className="text-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          Checked in at {new Date(modalTodayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <button
                          type="button"
                          disabled={modalSubmitting}
                          onClick={handleModalCheckOut}
                          className="w-full py-2.5 px-4 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 shadow-md shadow-rose-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                        >
                          <LogOut size={16} />
                          {modalSubmitting ? 'Checking Out...' : `Check Out ${modalSelectedEmployee.name}`}
                        </button>
                      </div>
                    ) : (
                      <div className="w-full py-2.5 px-4 rounded-xl font-bold text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center gap-2">
                        <CheckCircle size={15} />
                        Completed Today (In: {new Date(modalTodayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Out: {new Date(modalTodayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center py-6 px-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400">
                  Select an employee above to view today&apos;s status and Check In or Check Out in real time.
                </div>
              )}

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 block">
                  Notes (Optional)
                </label>
                <input
                  value={attForm.notes}
                  onChange={(e) => setAttForm({ ...attForm, notes: e.target.value })}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/50 shadow-sm transition-all placeholder:text-slate-400"
                  placeholder="E.g., Approved late arrival, client visit..."
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700/60 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowAttModal(false)}
                className="px-5 py-2.5 rounded-xl font-bold text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default ManagerAttendance;
