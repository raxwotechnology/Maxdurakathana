'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminSocialAnalytics from '../../../views/admin/AdminSocialAnalytics';

export default function AdminSocialAnalyticsRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="reports">
      <AdminSocialAnalytics />
    </ProtectedRoute>
  );
}
