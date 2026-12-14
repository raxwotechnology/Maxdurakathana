'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminCampaigns from '../../../views/admin/AdminCampaigns';

export default function AdminCampaignsRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="reports">
      <AdminCampaigns />
    </ProtectedRoute>
  );
}
