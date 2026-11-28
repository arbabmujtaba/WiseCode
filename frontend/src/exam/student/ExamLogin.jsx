import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, LogIn } from 'lucide-react';
import FormField from '../../components/ui/FormField';
import { errorCode, errorMessage, student } from '../api';
import { Brand } from './parts';
import { useExamConfig } from '../useExamConfig';

const schema = z.object({
  rollNumber: z.string().trim().min(1, 'Enter your roll number').max(40, 'Roll number is too long'),
  accessCode: z.string().trim().min(1, 'Enter the access code shown by the invigilator').max(20, 'Access code is too long'),
});

// Headline per error code from POST /exam/login. The server's message is shown underneath.
const TITLES = {
  INVALID_CREDENTIALS: 'Wrong roll number or access code',
  IP_MISMATCH: 'Already signed in on another computer',
  IP_IN_USE: 'This computer is already in use',
  NETWORK_NOT_ALLOWED: 'Not on the exam hall network',
  TOO_MANY_ATTEMPTS: 'Too many attempts',
  EXAM_NOT_STARTED: 'The exam has not started',
  EXAM_ENDED: 'The exam has ended',
  GROUP_NOT_FOUND: 'Your group is not set up',
  POOL_INVALID: 'Questions could not be assigned',
  NETWORK: 'Cannot reach the exam server',
};

export default function ExamLogin({ onSignedIn, notice }) {
  const config = useExamConfig();
  const [error, setError] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { rollNumber: '', accessCode: '' } });

  const onSubmit = async ({ rollNumber, accessCode }) => {
    setError(null);
    try {
      await student.login(rollNumber, accessCode);
      await onSignedIn();
    } catch (err) {
      const code = errorCode(err);
      setError({
        title: TITLES[code] || 'Sign-in failed',
        message:
          code === 'NETWORK'
            ? 'Check the network cable or Wi-Fi, then try again. Ask the invigilator if this keeps happening.'
            : errorMessage(err, 'Please try again.'),
      });
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-base-200 p-4">
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-xl">
        <form className="card-body gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="flex items-center justify-between gap-2">
            <Brand />
            {config.integrated && (
              <a href="/" className="btn btn-ghost btn-xs">
                ← WiseCode
              </a>
            )}
          </div>
          <div>
            <h1 className="text-2xl font-bold">Exam sign-in</h1>
            <p className="text-sm text-base-content/60">Use your roll number and the code on the projector.</p>
          </div>

          {notice && (
            <div role="status" className="alert alert-warning alert-soft text-sm">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}
          {error && (
            <div role="alert" className="alert alert-error alert-soft items-start text-sm" data-testid="login-error">
              <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{error.title}</p>
                <p>{error.message}</p>
              </div>
            </div>
          )}

          <FormField
            label="Roll number"
            autoComplete="off"
            autoFocus
            registration={register('rollNumber')}
            error={errors.rollNumber?.message}
            style={{ textTransform: 'uppercase' }}
          />
          <FormField
            label="Access code"
            autoComplete="off"
            registration={register('accessCode')}
            error={errors.accessCode?.message}
            style={{ textTransform: 'uppercase', letterSpacing: '0.15em' }}
          />
          <button type="submit" className="btn btn-primary mt-2" disabled={isSubmitting}>
            {isSubmitting ? <span className="loading loading-spinner loading-sm" /> : <LogIn size={16} />}
            Sign in
          </button>
        </form>
      </div>
    </div>
  );
}
