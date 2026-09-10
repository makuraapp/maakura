export interface User {
  id: string
  name: string
  email: string
  role: "admin" | "member"
  createdAt: string
  updatedAt: string
}

export interface CreateUserInput {
  name: string
  email: string
  password: string
  role?: "admin" | "member"
}
