'use client';
import { useEffect, useState } from 'react';

export default function BuyerDashboard() {
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    fetch('/api/v1/orders/buyer/orders')
      .then((res) => res.json())
      .then(setOrders);
  }, []);

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">My Parts Orders</h1>
      <div className="space-y-4">
        {orders.map((order: any) => (
          <div key={order.id} className="border p-4 rounded-lg shadow-sm bg-white">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="font-bold">{order.listing.title}</h3>
                <p className="text-sm text-gray-500">Order ID: {order.id}</p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  order.status === 'AT_BORDER'
                    ? 'bg-blue-100 text-blue-800'
                    : 'bg-green-100 text-green-800'
                }`}
              >
                {order.status.replace('_', ' ')}
              </span>
            </div>

            {/* Tracking Timeline */}
            <div className="mt-6 flex items-center justify-between text-[10px] text-gray-400">
              <div className="text-center">
                <div
                  className={`w-4 h-4 mx-auto rounded-full mb-1 ${order.status !== 'PENDING' ? 'bg-green-500' : 'bg-gray-200'}`}
                ></div>
                Paid
              </div>
              <div className="h-[2px] flex-1 bg-gray-200 mx-2"></div>
              <div className="text-center">
                <div
                  className={`w-4 h-4 mx-auto rounded-full mb-1 ${order.status === 'AT_BORDER' || order.status === 'DELIVERED' ? 'bg-blue-500' : 'bg-gray-200'}`}
                ></div>
                Tijuana Border
              </div>
              <div className="h-[2px] flex-1 bg-gray-200 mx-2"></div>
              <div className="text-center">
                <div
                  className={`w-4 h-4 mx-auto rounded-full mb-1 ${order.status === 'DELIVERED' ? 'bg-green-500' : 'bg-gray-200'}`}
                ></div>
                Delivered
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
