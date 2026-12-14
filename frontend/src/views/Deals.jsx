'use client';

import { useState, useEffect } from 'react';
import { Link } from '../utils/navigation';
import { Clock } from 'lucide-react';
import { getDeals } from '../services/api';
import { toast } from 'react-toastify';
import ProductCard from '../components/ProductCard';

const Deals = () => {
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [emailSub, setEmailSub] = useState('');
  const [timeLeft, setTimeLeft] = useState({ hours: 9, minutes: 28, seconds: 2 });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const dealsRes = await getDeals();
        setDeals(dealsRes.data || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev.seconds > 0) return { ...prev, seconds: prev.seconds - 1 };
        if (prev.minutes > 0) return { ...prev, minutes: 59, seconds: 59 };
        if (prev.hours > 0) return { hours: prev.hours - 1, minutes: 59, seconds: 59 };
        return { hours: 12, minutes: 0, seconds: 0 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleSubscribe = (e) => {
    e.preventDefault();
    if (emailSub) {
      toast.success('Thank you for subscribing to Mobixa deal alerts!');
      setEmailSub('');
    }
  };

  return (
    <div className="public-page min-h-screen">
      {/* ===== HERO BANNER (MATCHES SCREENSHOT 2) ===== */}
      <section className="base-container px-4 sm:px-6 mt-4 mb-10">
        <div className="bg-gradient-to-r from-blue-600 via-blue-600 to-blue-700 text-white rounded-[36px] px-8 py-8 md:py-10 text-center relative overflow-hidden shadow-lg shadow-blue-500/15">
          <div className="absolute -top-16 -right-16 w-80 h-80 rounded-full bg-white/10 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-16 -left-16 w-80 h-80 rounded-full bg-blue-400/20 blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-3xl mx-auto space-y-3">
          <span className="bg-white/15 border border-white/20 text-white/90 text-xs px-4 py-1.5 rounded-full inline-block font-medium">
            Exclusive Promotions
          </span>
          <h1 className="text-2xl md:text-4xl font-semibold tracking-tight text-white m-0">
            Mega Deals &amp; Offers
          </h1>
          <p className="max-w-2xl mx-auto text-blue-100 text-xs sm:text-sm mt-3 leading-relaxed">
            Limited-time offers on premium tech — grab them before they expire.
          </p>

          {/* Countdown Clock Box */}
          <div className="inline-flex items-center gap-1.5 text-white/80 text-xs mt-1">
            <Clock size={12} />
            <span>Offers expire in</span>
            <span className="font-mono font-semibold text-white">
              {String(timeLeft.hours).padStart(2, '0')} : {String(timeLeft.minutes).padStart(2, '0')} : {String(timeLeft.seconds).padStart(2, '0')}
            </span>
          </div>
        </div>
        </div>
      </section>

      {/* ===== DEALS GRID (MATCHES SCREENSHOT 2) ===== */}
      <section className="base-container px-4 sm:px-6 mb-16">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 animate-pulse">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="bg-slate-200 rounded-3xl h-96" />
            ))}
          </div>
        ) : deals.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 p-8 max-w-md mx-auto">
            
            <h3 className="font-bold text-lg text-slate-800 mt-2">No active mega deals right now</h3>
            <p className="text-xs text-slate-500 mb-4">Check back soon for limited-time flash sales!</p>
            <Link to="/shop" className="inline-block bg-blue-600 text-white font-bold text-xs px-6 py-2.5 rounded-xl">
              Browse All Products
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {deals.map((product) => (
              <ProductCard key={product._id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* ===== SUBSCRIBE BANNER (MATCHES SCREENSHOT 2) ===== */}
      <section className="base-container px-4 sm:px-6 pb-20">
        <div className="w-full bg-blue-600 rounded-3xl p-6 sm:p-10 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-blue-200">Subscribe &amp; Save More</span>
            <h3 className="text-2xl font-bold text-white mt-1 mb-1">Get exclusive deal alerts</h3>
            <p className="text-blue-100 text-xs sm:text-sm m-0">Be the first to know about flash sales and new arrivals.</p>
          </div>

          <form onSubmit={handleSubscribe} className="flex w-full md:w-auto gap-2">
            <input
              type="email"
              required
              value={emailSub}
              onChange={(e) => setEmailSub(e.target.value)}
              placeholder="your@email.com"
              className="bg-blue-700/80 border border-blue-400/40 rounded-xl px-4 py-2.5 text-xs text-white placeholder:text-blue-200 focus:outline-none focus:ring-2 focus:ring-white w-full md:w-64"
            />
            <button
              type="submit"
              className="bg-white text-blue-700 font-bold text-xs px-5 py-2.5 rounded-xl hover:bg-blue-50 transition-all flex-shrink-0"
            >
              Subscribe
            </button>
          </form>
        </div>
      </section>
    </div>
  );
};

export default Deals;
