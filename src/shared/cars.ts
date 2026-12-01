export type CarId = 'merah' | 'biru' | 'hijau' | 'kuning' | 'ungu' | 'oranye';

export interface CarConfig {
  id: CarId;
  name: string;
  number: string;
  color: number;
  colorHex: string;
  colorSoft: string;
  colorDark: string;
  textOnColor: string;
}

export const CARS: CarConfig[] = [
  {
    id: 'merah',
    name: 'Merah',
    number: '11',
    color: 0xff3b30,
    colorHex: '#ff3b30',
    colorSoft: '#ffb4ae',
    colorDark: '#7a120d',
    textOnColor: '#fff5f4',
  },
  {
    id: 'biru',
    name: 'Biru',
    number: '23',
    color: 0x2f8bff,
    colorHex: '#2f8bff',
    colorSoft: '#a9ccff',
    colorDark: '#0d3266',
    textOnColor: '#f4f9ff',
  },
  {
    id: 'hijau',
    name: 'Hijau',
    number: '31',
    color: 0x17d47c,
    colorHex: '#17d47c',
    colorSoft: '#9ef4c8',
    colorDark: '#064c2c',
    textOnColor: '#f0fff8',
  },
  {
    id: 'kuning',
    name: 'Kuning',
    number: '44',
    color: 0xffd028,
    colorHex: '#ffd028',
    colorSoft: '#ffeda1',
    colorDark: '#6e5200',
    textOnColor: '#241a00',
  },
  {
    id: 'ungu',
    name: 'Ungu',
    number: '58',
    color: 0xa855f7,
    colorHex: '#a855f7',
    colorSoft: '#d5b4ff',
    colorDark: '#40156e',
    textOnColor: '#fbf5ff',
  },
  {
    id: 'oranye',
    name: 'Oranye',
    number: '88',
    color: 0xff7a18,
    colorHex: '#ff7a18',
    colorSoft: '#ffc79c',
    colorDark: '#6f2c00',
    textOnColor: '#fff9f2',
  },
];

export const CAR_IDS = CARS.map((car) => car.id) as CarId[];

export function getCar(id: string): CarConfig | undefined {
  return CARS.find((car) => car.id === id);
}

export function isCarId(value: unknown): value is CarId {
  return typeof value === 'string' && CAR_IDS.includes(value as CarId);
}
