import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { map } from 'rxjs';

export const roleGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const roles = (route.data['roles'] as string[] | undefined) ?? [];
  const permission = route.data['permission'] as string | undefined;

  // If nothing specific is required, allow access
  if (roles.length === 0 && !permission) {
    return true;
  }

  const checkRole = () => {
    return authService.hasRole(roles) ||
      (permission && authService.opens(permission))
      ? true
      : router.parseUrl('/dashboard');
  };

  // If already loaded
  if (authService.currentUser()) {
    return checkRole();
  }

  // Wait for profile to load (using the shared fetchProfile observable)
  return authService.fetchProfile().pipe(
    map((profile) => {
      if (!profile) return router.parseUrl('/login');
      return checkRole();
    }),
  );
};
