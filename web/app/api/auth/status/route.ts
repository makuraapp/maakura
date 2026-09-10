import { NextResponse } from "next/server"
import { getUserCount } from "@/features/users/queries/get-users"

export async function GET() {
  try {
    const count = await getUserCount()
    return NextResponse.json({
      userCount: count,
      isInitialSetup: count === 0,
    })
  } catch {
    return NextResponse.json({ userCount: 0, isInitialSetup: false })
  }
}
