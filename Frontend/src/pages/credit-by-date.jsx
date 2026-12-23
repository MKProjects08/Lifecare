import React, { useState, useEffect, useMemo, useRef } from 'react';
import { customerService } from '../services/customerService';
import { orderService } from '../services/orderService';
import { toast, ToastContainer } from 'react-toastify';
import "react-toastify/dist/ReactToastify.css";

const DATE_FILTERS = [
  { id: 'all', label: 'All Credits' },
  { id: 'lt30', label: 'Less than 30 days' },
  { id: 'lt60', label: 'Less than 60 days' },
  { id: 'lt90', label: 'Less than 90 days' },
  { id: 'gt90', label: 'Over 90 days' },
];

const toNumber = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return isNaN(n) ? 0 : n;
};

const isUnpaidPrintedBill = (order) => {
  const printed = (parseInt(order.print_count, 10) || 0) > 0;
  const unpaid = String(order.paymentstatus || '').toLowerCase() !== 'paid';
  return printed && unpaid && order.Customer_ID;
};

const getBillDate = (order) => order.created_at || order.paid_date || null;

const getBillAgeDays = (dateString) => {
  if (!dateString) return null;
  const billDate = new Date(dateString);
  if (isNaN(billDate.getTime())) return null;
  const today = new Date();
  billDate.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((today.getTime() - billDate.getTime()) / 86400000));
};

const matchesDateFilter = (ageDays, filterId) => {
  if (ageDays === null || ageDays === undefined) return false;
  if (filterId === 'lt30') return ageDays < 30;
  if (filterId === 'lt60') return ageDays < 60;
  if (filterId === 'lt90') return ageDays < 90;
  if (filterId === 'gt90') return ageDays >= 90;
  return true;
};

const CreditByDate = () => {
  const [allPharmacyCredits, setAllPharmacyCredits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const [pendingOrders, setPendingOrders] = useState([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    loadCreditByDate();
  }, []);

  const loadCreditByDate = async () => {
    try {
      setLoading(true);
      setError('');

      const [customers, orders] = await Promise.all([
        customerService.getAllCustomers(),
        orderService.getAllOrders(),
      ]);

      const customerMap = new Map();
      customers.forEach((c) => {
        const customerId = c.Customer_ID || c.id;
        customerMap.set(String(customerId), c);
      });

      const grouped = new Map();

      (orders || []).forEach((order) => {
        if (!isUnpaidPrintedBill(order)) return;

        const customerId = order.Customer_ID;
        const billDate = getBillDate(order);
        const ageDays = getBillAgeDays(billDate);
        const amount = toNumber(order.gross_total);
        const customer = customerMap.get(String(customerId));
        const pharmacyName =
          order.CustomerName ||
          customer?.pharmacyname ||
          `Customer ${customerId}`;

        if (!grouped.has(String(customerId))) {
          grouped.set(String(customerId), {
            customerId,
            pharmacyName,
            storedCredits: toNumber(customer?.credits),
            bills: [],
          });
        }

        grouped.get(String(customerId)).bills.push({
          ...order,
          billDate,
          ageDays,
          amount,
        });
      });

      const pharmacies = Array.from(grouped.values())
        .map((row) => {
          const bills = row.bills.sort((a, b) => (b.ageDays || 0) - (a.ageDays || 0));
          const credits = bills.reduce((sum, bill) => sum + bill.amount, 0);
          const oldestAge = bills.reduce((max, bill) => Math.max(max, bill.ageDays || 0), 0);
          const oldestBillDate = bills[0]?.billDate || null;
          return {
            ...row,
            bills,
            credits,
            billCount: bills.length,
            oldestAge,
            oldestBillDate,
            statusLabel: credits > 0 ? 'Has Credit' : 'No Credit',
          };
        })
        .filter((row) => row.credits > 0)
        .sort((a, b) => b.credits - a.credits);

      setAllPharmacyCredits(pharmacies);
    } catch (err) {
      setError('Failed to load credit by date data: ' + err.message);
      console.error('Error loading credit by date:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredPharmacies = useMemo(() => {
    return allPharmacyCredits
      .map((pharmacy) => {
        const bills = pharmacy.bills.filter((bill) => matchesDateFilter(bill.ageDays, dateFilter));
        const credits = bills.reduce((sum, bill) => sum + bill.amount, 0);
        const oldestAge = bills.reduce((max, bill) => Math.max(max, bill.ageDays || 0), 0);
        const oldestBillDate = bills.length
          ? bills.reduce((oldest, bill) => {
              if (!oldest) return bill.billDate;
              return new Date(bill.billDate) < new Date(oldest) ? bill.billDate : oldest;
            }, null)
          : null;

        return {
          ...pharmacy,
          bills,
          credits,
          billCount: bills.length,
          oldestAge,
          oldestBillDate,
          statusLabel: credits > 0 ? 'Has Credit' : 'No Credit',
        };
      })
      .filter((pharmacy) => pharmacy.credits > 0)
      .sort((a, b) => b.credits - a.credits);
  }, [allPharmacyCredits, dateFilter]);

  const totalCredits = useMemo(
    () => filteredPharmacies.reduce((sum, row) => sum + row.credits, 0),
    [filteredPharmacies]
  );

  const totalBills = useMemo(
    () => filteredPharmacies.reduce((sum, row) => sum + row.billCount, 0),
    [filteredPharmacies]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [rowsPerPage, dateFilter]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const pageSizeOptions = useMemo(() => {
    const total = filteredPharmacies.length;
    if (total === 0) return [10];

    const options = new Set();
    options.add(total);
    let power = 1;
    while (power <= total) {
      options.add(power);
      power *= 2;
    }
    [2, 3, 5, 10].forEach((divisor) => {
      const val = Math.floor(total / divisor);
      if (val >= 5 && val <= total) options.add(val);
    });
    const sorted = Array.from(options).sort((a, b) => a - b);
    return sorted.slice(-4);
  }, [filteredPharmacies.length]);

  useEffect(() => {
    const total = filteredPharmacies.length;

    if (total === 0) {
      setRowsPerPage(10);
      return;
    }

    const lastOption = pageSizeOptions[pageSizeOptions.length - 1];

    if (total <= 10 && rowsPerPage === 10) {
      setRowsPerPage(lastOption);
      return;
    }

    if (!pageSizeOptions.includes(rowsPerPage)) {
      setRowsPerPage(pageSizeOptions[0] || 10);
    }
  }, [pageSizeOptions, rowsPerPage, filteredPharmacies.length]);

  const indexOfLastRow = currentPage * rowsPerPage;
  const indexOfFirstRow = indexOfLastRow - rowsPerPage;
  const currentRows = filteredPharmacies.slice(indexOfFirstRow, indexOfLastRow);
  const totalPages = Math.max(1, Math.ceil(filteredPharmacies.length / rowsPerPage));

  const getPageNumbers = () => {
    const pages = [];
    pages.push(1);
    if (currentPage > 3) pages.push(-1);
    for (let i = Math.max(2, currentPage - 1); i < currentPage; i++) pages.push(i);
    if (currentPage !== 1 && currentPage !== totalPages) pages.push(currentPage);
    for (let i = currentPage + 1; i <= Math.min(totalPages - 1, currentPage + 2); i++) pages.push(i);
    if (currentPage < totalPages - 2) pages.push(-1);
    if (totalPages > 1 && pages[pages.length - 1] !== totalPages) pages.push(totalPages);
    return Array.from(new Set(pages.filter(p => p > 0)));
  };

  const formatCurrency = (amount) => {
    const n = typeof amount === 'string' ? parseFloat(amount) : amount;
    return isNaN(n) ? '0.00' : n.toFixed(2);
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString();
  };

  const activeFilterLabel = DATE_FILTERS.find((f) => f.id === dateFilter)?.label || 'All Credits';

  const handleViewPendingOrders = (customer) => {
    if (!customer.bills.length) {
      toast.info('No pending bills for this pharmacy in the selected date filter');
      return;
    }
    setSelectedCustomer(customer);
    setPendingOrders(customer.bills);
    setShowOrdersModal(true);
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="flex justify-center items-center py-8">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Loading credit by date...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !loading) {
    return (
      <div className="p-6">
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
          <div className="flex justify-between items-center">
            <span>{error}</span>
            <button
              onClick={loadCreditByDate}
              className="bg-red-600 text-white px-3 py-1 rounded hover:bg-red-700 text-sm"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-3xl font-bold text-[#3F75B0]">Credit by Date</h2>
          <p className="text-sm text-gray-500 mt-1">Pharmacies with unpaid printed bills, filtered by bill age</p>
        </div>
        <button
          onClick={loadCreditByDate}
          className="bg-[#048dcc] text-white px-4 py-2 rounded-lg hover:bg-[#3F75B0] flex items-center transition-colors duration-200"
        >
          <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Refresh
        </button>
      </div>

      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <p className="text-sm font-medium text-gray-700 mb-3">Bill date filters</p>
        <div className="flex flex-wrap gap-2">
          {DATE_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setDateFilter(filter.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === filter.id
                  ? 'bg-[#3F75B0] text-white'
                  : 'bg-[#E1F2F5] text-[#3F75B0] hover:bg-[#cfe8ee]'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <div className="bg-white p-6 rounded-lg shadow border-l-4 border-blue-500">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm text-gray-600">Pharmacies With Credit</p>
              <p className="text-2xl font-bold text-gray-800">{filteredPharmacies.length}</p>
            </div>
            <div className="bg-blue-100 p-3 rounded-full">
              <svg className="w-6 h-6 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            </div>
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow border-l-4 border-yellow-500">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm text-gray-600">Unpaid Bills</p>
              <p className="text-2xl font-bold text-gray-800">{totalBills}</p>
            </div>
            <div className="bg-yellow-100 p-3 rounded-full">
              <svg className="w-6 h-6 text-yellow-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            </div>
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow border-l-4 border-red-500">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm text-gray-600">Total Credits ({activeFilterLabel})</p>
              <p className="text-2xl font-bold text-red-600">{formatCurrency(totalCredits)}</p>
            </div>
            <div className="bg-red-100 p-3 rounded-full">
              <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1" />
              </svg>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow">
        <div className="overflow-x-auto">
          <table className="min-w-full table-auto">
            <thead>
              <tr className="bg-[#E1F2F5]">
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Pharmacy Name</th>
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Customer ID</th>
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Credits Amount</th>
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Bills</th>
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Oldest Bill</th>
                <th className="py-3 px-4 text-left font-semibold text-gray-700">Status</th>
              </tr>
            </thead>
            <tbody>
              {currentRows.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-8 px-4 text-center text-gray-500">
                    <div className="flex flex-col items-center">
                      <svg className="w-12 h-12 text-gray-400 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <p className="text-lg font-medium">No pharmacies with credits found</p>
                      <p className="text-sm">Try another date filter or refresh the page</p>
                    </div>
                  </td>
                </tr>
              ) : (
                currentRows.map((customer) => (
                  <tr key={customer.customerId} className="border-b border-[#E1F2F5] hover:bg-gray-50 text-left">
                    <td className="py-3 px-4">
                      <p className="font-medium text-gray-900">{customer.pharmacyName}</p>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-sm text-gray-500 font-mono">#{customer.customerId}</span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-lg font-bold text-red-600">{formatCurrency(customer.credits)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-sm text-gray-700">{customer.billCount}</span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-sm text-gray-800">{formatDate(customer.oldestBillDate)}</p>
                      <p className="text-xs text-gray-500">{customer.oldestAge} days</p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
                          {customer.statusLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleViewPendingOrders(customer)}
                          className="p-1 rounded-full hover:bg-gray-100 text-[#3F75B0]"
                          title="View unpaid bills"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-[#E1F2F5] bg-gray-50 px-4 py-3">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-gray-700">Rows per page:</span>

              <div className="relative" ref={dropdownRef}>
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-1 border border-gray-300 rounded px-3 py-1 text-sm bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {rowsPerPage}
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {dropdownOpen && (
                  <div className="absolute top-full left-0 mt-1 w-20 bg-white border border-gray-300 rounded-md shadow-lg z-10">
                    {pageSizeOptions.map((size) => (
                      <button
                        key={size}
                        onClick={() => {
                          setRowsPerPage(size);
                          setDropdownOpen(false);
                        }}
                        className="block w-full text-left px-3 py-2 text-sm hover:bg-blue-100 transition-colors"
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="text-sm font-semibold text-gray-700">
              Total Pharmacies: {filteredPharmacies.length}
            </div>
          </div>

          <div className="mt-4 flex justify-center items-center space-x-1">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="px-3 py-1 rounded border border-gray-300 text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
            >
              Previous
            </button>

            {getPageNumbers().length > 0 ? (
              getPageNumbers().map((num) => (
                <button
                  key={num}
                  onClick={() => setCurrentPage(num)}
                  className={`px-3 py-1 rounded text-sm font-medium ${
                    currentPage === num
                      ? "bg-[#3F75B0] text-white"
                      : "border border-gray-300 hover:bg-gray-100"
                  }`}
                >
                  {num}
                </button>
              ))
            ) : (
              <button className="px-3 py-1 rounded text-sm font-medium bg-[#3F75B0] text-white">
                1
              </button>
            )}

            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="px-3 py-1 rounded border border-gray-300 text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
            >
              Next
            </button>
          </div>

          <div className="mt-2 text-center text-sm text-gray-500">
            Showing {filteredPharmacies.length === 0 ? 0 : indexOfFirstRow + 1}–{Math.min(indexOfLastRow, filteredPharmacies.length)} of {filteredPharmacies.length} pharmacies
          </div>
        </div>
      </div>

      {filteredPharmacies.length > 0 && (
        <div className="mt-4 bg-orange-50 border border-orange-200 rounded-lg p-4">
          <div className="flex items-start">
            <svg className="w-5 h-5 text-orange-600 mt-0.5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div>
              <p className="text-sm text-orange-800">
                <strong>Note:</strong> This page lists pharmacies with unpaid printed bills. Bill age is counted from the bill date. Less than 60 days includes bills under 30 days, and less than 90 days includes bills under 60 days.
              </p>
            </div>
          </div>
        </div>
      )}

      {showOrdersModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900 bg-opacity-10 backdrop-blur-sm">
          <div className="bg-white rounded-lg shadow-lg max-w-4xl w-full mx-4 max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-semibold text-gray-800">Unpaid Bills</h3>
                {selectedCustomer && (
                  <p className="text-sm text-gray-500">
                    {selectedCustomer.pharmacyName} (#{selectedCustomer.customerId}) · {activeFilterLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowOrdersModal(false);
                  setPendingOrders([]);
                  setSelectedCustomer(null);
                }}
                className="text-gray-500 hover:text-gray-700"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="overflow-x-auto">
                <table className="min-w-full table-auto">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Order ID</th>
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Agency</th>
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Bill Date</th>
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Age</th>
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Gross Total</th>
                      <th className="py-2 px-3 text-left text-sm font-semibold text-gray-700">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingOrders.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="py-6 px-4 text-center text-gray-500 text-sm">
                          No unpaid bills found.
                        </td>
                      </tr>
                    ) : (
                      pendingOrders.map((order) => (
                        <tr key={order.Order_ID || order.id} className="border-b border-gray-100">
                          <td className="py-2 px-3 text-sm font-mono text-blue-600">
                            {order.FormattedOrderID || `ORD-${order.Order_ID || order.id}`}
                          </td>
                          <td className="py-2 px-3 text-sm text-gray-800">{order.AgencyName || 'N/A'}</td>
                          <td className="py-2 px-3 text-sm text-gray-800">
                            {formatDate(order.billDate || order.created_at || order.paid_date)}
                          </td>
                          <td className="py-2 px-3 text-sm text-gray-800">
                            {order.ageDays ?? 'N/A'} days
                          </td>
                          <td className="py-2 px-3 text-sm text-gray-800">{formatCurrency(order.gross_total)}</td>
                          <td className="py-2 px-3 text-sm">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
                              {order.paymentstatus || 'pending'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-6 py-4 border-t flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowOrdersModal(false);
                  setPendingOrders([]);
                  setSelectedCustomer(null);
                }}
                className="px-4 py-2 rounded bg-gray-200 text-gray-700 text-sm hover:bg-gray-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer position="top-right" autoClose={3000} />
    </div>
  );
};

export default CreditByDate;
