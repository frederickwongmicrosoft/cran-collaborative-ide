import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function hasSupabaseEnv() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export async function GET(req: NextRequest) {
  if (!hasSupabaseEnv()) {
    console.error("[room-snapshot GET] NEXT_PUBLIC_SUPABASE_URL atau ANON_KEY kosong");
    return NextResponse.json(
      { error: "Variabel environment Supabase belum terkonfigurasi" },
      { status: 500 }
    );
  }

  const roomId = req.nextUrl.searchParams.get("roomId")?.trim();
  if (!roomId) {
    return NextResponse.json({ error: "roomId wajib diisi" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("room_snapshots")
    .select("room_id, code, updated_at")
    .eq("room_id", roomId)
    .maybeSingle();

  if (error) {
    console.error("[room-snapshot GET error]:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    roomId,
    code: data?.code ?? null,
    updatedAt: data?.updated_at ?? null,
  });
}

export async function POST(req: NextRequest) {
  if (!hasSupabaseEnv()) {
    console.error("[room-snapshot POST] NEXT_PUBLIC_SUPABASE_URL atau ANON_KEY kosong");
    return NextResponse.json(
      { error: "Variabel environment Supabase belum terkonfigurasi" },
      { status: 500 }
    );
  }

  try {
    const body = await req.json();
    const roomId = typeof body?.roomId === "string" ? body.roomId.trim() : "";
    const code = typeof body?.code === "string" ? body.code : "";

    if (!roomId) {
      return NextResponse.json(
        { error: "roomId wajib diisi" },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("room_snapshots")
      .upsert(
        {
          room_id: roomId,
          code,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "room_id" }
      )
      .select("room_id, updated_at")
      .single();

    if (error) {
      console.error("[room-snapshot POST error]:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      roomId: data.room_id,
      updatedAt: data.updated_at,
    });
  } catch (err) {
    console.error("[room-snapshot POST catch]:", err);
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }
}