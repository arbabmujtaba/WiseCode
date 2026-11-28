import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useDispatch, useSelector } from 'react-redux';
import { NavLink, useLocation } from 'react-router';
import { AlertCircle, CheckCircle2, LogIn, ShieldCheck } from 'lucide-react';
import { clearAuthError, loginUser } from '../store/authSlice';
import AuthLayout from '../components/layout/AuthLayout';
import FormField from '../components/ui/FormField';

const loginSchema = z.object({
  emailId: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

function Login() {
  const dispatch = useDispatch();
  const location = useLocation();
  const justRegistered = location.state?.registered === true;
  const adminLogin = /^\/(admin|host)/.test(location.state?.from || '');
  const { loading, error } = useSelector((state) => state.auth);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { emailId: location.state?.emailId || '' },
  });

  useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  const onSubmit = (data) => dispatch(loginUser(data));

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to continue solving.">
      {adminLogin && !justRegistered && !error && (
        <div role="status" className="alert alert-info alert-soft mb-5 text-sm">
          <ShieldCheck size={16} /> <span>Admin mode: sign in with an administrator account to continue.</span>
        </div>
      )}

            {justRegistered && !error && (
        <div role="status" className="alert alert-success alert-soft mb-5 text-sm">
          <CheckCircle2 size={16} /> <span>Account created successfully. Please sign in.</span>
        </div>
      )}

      {error && (
        <div role="alert" className="alert alert-error alert-soft mb-5 text-sm">
          <AlertCircle size={16} /> <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <FormField
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          registration={register('emailId')}
          error={errors.emailId?.message}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          registration={register('password')}
          error={errors.password?.message}
        />
        <button type="submit" className="btn btn-primary w-full" disabled={loading}>
          {loading ? <span className="loading loading-spinner loading-sm" /> : <LogIn size={16} />}
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-base-content/70">
        New to WiseCode?{' '}
        <NavLink to="/signup" className="link link-primary font-medium">
          Create an account
        </NavLink>
      </p>
    </AuthLayout>
  );
}

export default Login;
