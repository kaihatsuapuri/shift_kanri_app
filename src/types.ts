export type Staff = {
  id: string
  name: string
  color: string
}

export type Shift = {
  id: string
  staffId: string
  date: string // YYYY-MM-DD
  start: string // HH:mm
  end: string // HH:mm
}
