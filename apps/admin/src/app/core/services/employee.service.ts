import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { allPages } from '../all-pages';

/** The most employees the API returns in one page. */
const PAGE_SIZE = 100;

export interface Employee {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  displayName?: string;
  primaryEmail?: string;
  primaryMobile?: string;
  employmentType?: string;
  employmentStatus?: string;
  joiningDate?: string;
  userId?: string;
  createdAt?: string;
}

export interface CreateEmployeePayload {
  employeeCode: string;
  firstName: string;
  lastName: string;
  primaryEmail?: string;
  primaryMobile?: string;
  joiningDate?: string;
  employmentType?: string;
  roleId?: string;
}

/** null empties a field; a field left out keeps its value. */
export interface UpdateEmployeePayload {
  firstName?: string;
  lastName?: string;
  primaryEmail?: string | null;
  primaryMobile?: string | null;
  joiningDate?: string | null;
  employmentType?: string | null;
  employmentStatus?: string;
}

export interface CreateEmployeeResult extends Employee {
  // Present only when a login account was provisioned (roleId supplied).
  tempPassword?: string;
}

export interface EmployeeInviteResult {
  message: string;
  email: string;
  workspaceId: string;
}

@Injectable({
  providedIn: 'root',
})
export class EmployeeService {
  private http = inject(HttpClient);
  private readonly api = '/api/v1/employees';

  /** Every employee the signed-in person may see. */
  findAll(): Observable<Employee[]> {
    return allPages(PAGE_SIZE, (cursor) =>
      this.http.get<Employee[]>(this.api, {
        params: { take: PAGE_SIZE, ...(cursor && { cursor }) },
      }),
    );
  }

  /** For pickers: nobody who was deactivated. */
  findActive(): Observable<Employee[]> {
    return this.findAll().pipe(
      map((rows) =>
        rows.filter((row) => (row.employmentStatus ?? 'ACTIVE') === 'ACTIVE'),
      ),
    );
  }

  create(payload: CreateEmployeePayload): Observable<CreateEmployeeResult> {
    return this.http.post<CreateEmployeeResult>(this.api, payload);
  }

  update(id: string, payload: UpdateEmployeePayload): Observable<Employee> {
    return this.http.patch<Employee>(`${this.api}/${id}`, payload);
  }

  remove(id: string): Observable<Employee> {
    return this.http.delete<Employee>(`${this.api}/${id}`);
  }

  invite(id: string): Observable<EmployeeInviteResult> {
    return this.http.post<EmployeeInviteResult>(`${this.api}/${id}/invite`, {});
  }
}
