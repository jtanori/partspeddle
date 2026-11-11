'use client';
import { useEffect, useState } from 'react';

export default function SellerDashboard() {
  const [stats, setStats] = useState({ active: 0, sold: 0, draft: 0 });
  const [inventory, setInventory] = useState([]);

  useEffect(() => {
    fetch('/api/v1/listings/seller/stats')
      .then((res) => res.json())
      .then(setStats);
    fetch('/api/v1/listings/seller/inventory')
      .then((res) => res.json())
      .then(setInventory);
  }, []);

  return (
    <div className="p-6 bg-gray-50 min-h-screen">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-2xl font-bold mb-6 text-gray-800">Yard Management</h1>

        {/* Stats Cards */}
        <div className="grid grid-cols-3 gap-6 mb-8">
          <div className="bg-white p-6 rounded-xl shadow-sm border-b-4 border-green-500">
            <p className="text-gray-500 text-sm">Active Listings</p>
            <h2 className="text-3xl font-black">{stats.active}</h2>
          </div>
          <div className="bg-white p-6 rounded-xl shadow-sm border-b-4 border-blue-500">
            <p className="text-gray-500 text-sm">Parts Sold</p>
            <h2 className="text-3xl font-black">{stats.sold}</h2>
          </div>
          <div className="bg-white p-6 rounded-xl shadow-sm border-b-4 border-yellow-500">
            <p className="text-gray-500 text-sm">Drafts</p>
            <h2 className="text-3xl font-black">{stats.draft}</h2>
          </div>
        </div>

        {/* Inventory Table */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <table className="w-full text-left">
            <thead className="bg-gray-100 text-gray-600 text-sm">
              <tr>
                <th className="p-4">Part Title</th>
                <th className="p-4">Price</th>
                <th className="p-4">Status</th>
                <th className="p-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {inventory.map((item: any) => (
                <tr key={item.id} className="border-t">
                  <td className="p-4 font-medium">{item.title}</td>
                  <td className="p-4">${item.price}</td>
                  <td className="p-4">
                    <span className="text-xs bg-gray-100 px-2 py-1 rounded">{item.status}</span>
                  </td>
                  <td className="p-4">
                    <button className="text-blue-600 text-sm hover:underline">Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
