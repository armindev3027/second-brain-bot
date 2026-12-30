/**
 * weather.js — Comprehensive Live Weather & 3-Day Forecast Engine via Open-Meteo
 * Includes all 31 Iranian provincial capitals + major cities + global geocoding fallback.
 */
import { fetch } from 'sdk';
import { normalizePersianText, toPersianDigits } from './persian.js';

export const CITY_COORDINATES = {
  'تهران': { lat: 35.6892, lon: 51.3890, name: 'تهران' },
  'مشهد': { lat: 36.2972, lon: 59.6067, name: 'مشهد' },
  'اصفهان': { lat: 32.6546, lon: 51.6680, name: 'اصفهان' },
  'شیراز': { lat: 29.5918, lon: 52.5837, name: 'شیراز' },
  'تبریز': { lat: 38.0800, lon: 46.2919, name: 'تبریز' },
  'کرج': { lat: 35.8400, lon: 50.9391, name: 'کرج' },
  'اهواز': { lat: 31.3183, lon: 48.6706, name: 'اهواز' },
  'قم': { lat: 34.6401, lon: 50.8764, name: 'قم' },
  'رشت': { lat: 37.2808, lon: 49.5832, name: 'رشت' },
  'کرمانشاه': { lat: 34.3142, lon: 47.0650, name: 'کرمانشاه' },
  'یزد': { lat: 31.8974, lon: 54.3569, name: 'یزد' },
  'ارومیه': { lat: 37.5527, lon: 45.0761, name: 'ارومیه' },
  'زاهدان': { lat: 29.4963, lon: 60.8629, name: 'زاهدان' },
  'همدان': { lat: 34.7982, lon: 48.5146, name: 'همدان' },
  'قزوین': { lat: 36.2688, lon: 50.0041, name: 'قزوین' },
  'ساری': { lat: 36.5633, lon: 53.0601, name: 'ساری' },
  'بندرعباس': { lat: 27.1832, lon: 56.2666, name: 'بندرعباس' },
  'کرمان': { lat: 30.2839, lon: 57.0834, name: 'کرمان' },
  'اردبیل': { lat: 38.2498, lon: 48.2933, name: 'اردبیل' },
  'گرگان': { lat: 36.8427, lon: 54.4353, name: 'گرگان' },
  'سنندج': { lat: 35.3219, lon: 46.9862, name: 'سنندج' },
  'خرم اباد': { lat: 33.4878, lon: 48.3558, name: 'خرم‌آباد' },
  'بوشهر': { lat: 28.9234, lon: 50.8203, name: 'بوشهر' },
  'زنجان': { lat: 36.6736, lon: 48.4787, name: 'زنجان' },
  'اراک': { lat: 34.0917, lon: 49.6892, name: 'اراک' },
  'ایلام': { lat: 33.6374, lon: 46.4227, name: 'ایلام' },
  'شهرکرد': { lat: 32.3256, lon: 50.8644, name: 'شهرکرد' },
  'بیرجند': { lat: 32.8649, lon: 59.2211, name: 'بیرجند' },
  'بجنورد': { lat: 37.4747, lon: 57.3290, name: 'بجنورد' },
  'سمنان': { lat: 35.5729, lon: 53.3971, name: 'سمنان' },
  'یاسوج': { lat: 30.6682, lon: 51.5880, name: 'یاسوج' },
  'کیش': { lat: 26.5578, lon: 54.0194, name: 'کیش' },
  'قشم': { lat: 26.9581, lon: 56.2719, name: 'قشم' },
  'کاشان': { lat: 33.9850, lon: 51.4100, name: 'کاشان' },
  'ابادان': { lat: 30.3392, lon: 48.3043, name: 'آبادان' },
  'چابهار': { lat: 25.2919, lon: 60.6430, name: 'چابهار' },
  'رامسر': { lat: 36.9244, lon: 50.6419, name: 'رامسر' },
  'بندر انزلی': { lat: 37.4727, lon: 49.4622, name: 'بندر انزلی' },
  'نیشابور': { lat: 36.2133, lon: 58.7958, name: 'نیشابور' },
  'دزفول': { lat: 32.3811, lon: 48.4058, name: 'دزفول' },
};

export const IRAN_CITIES_LIST = Object.values(CITY_COORDINATES).map((c) => c.name);

export function getWeatherInfo(code, isDay = 1) {
  if (code === 0) {
    return {
      label: isDay ? 'آسمان صاف و آفتابی' : 'آسمان صاف و مهتابی',
      icon: isDay ? '☀️' : '🌙',
    };
  }
  if (code === 1) return { label: 'غالباً صاف', icon: isDay ? '🌤' : '🌙' };
  if (code === 2) return { label: 'قسمتی ابری', icon: '⛅' };
  if (code === 3) return { label: 'ابری و گرفته', icon: '☁️' };
  if ([45, 48].includes(code)) return { label: 'مه‌آلود و غبار', icon: '🌫' };
  if ([51, 53, 55, 56, 57].includes(code)) return { label: 'باران نم‌نم و ملایم', icon: '🌦' };
  if ([61, 63, 65, 66, 67].includes(code)) return { label: 'بارندگی باران', icon: '🌧' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: 'بارش برف', icon: '❄️' };
  if ([80, 81, 82].includes(code)) return { label: 'رگبار باران', icon: '⛈' };
  if ([95, 96, 99].includes(code)) return { label: 'رعد و برق و طوفان', icon: '⚡' };
  return { label: 'شرایط جوی متغیر', icon: '🌤' };
}

async function resolveCityCoordinates(rawCityName) {
  const normCity = normalizePersianText(rawCityName || 'تهران');
  if (CITY_COORDINATES[normCity]) {
    return CITY_COORDINATES[normCity];
  }

  for (const [key, val] of Object.entries(CITY_COORDINATES)) {
    if (normCity === key || normCity === normalizePersianText(val.name)) {
      return val;
    }
  }

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      (rawCityName || 'تهران').trim()
    )}&count=1&language=fa&format=json`;
    const geoRes = await fetch(geoUrl);
    if (geoRes.ok) {
      const geoData = await geoRes.json();
      const first = geoData?.results?.[0];
      if (first && first.latitude !== undefined && first.longitude !== undefined) {
        return {
          lat: first.latitude,
          lon: first.longitude,
          name: first.name || rawCityName.trim(),
        };
      }
    }
  } catch (err) {
    console.warn('Geocoding lookup failed, falling back:', err.message);
  }

  return CITY_COORDINATES['تهران'];
}

const PERSIAN_WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

/**
 * Returns structured, high-precision live weather + 4-day daily forecast for Mini App & Bot
 */
export async function getWeatherDetails(cityName = 'تهران') {
  const matched = await resolveCityCoordinates(cityName);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${matched.lat}&longitude=${matched.lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max` +
      `&timezone=Asia%2FTehran&forecast_days=4`;

    const res = await fetch(url);
    if (!res.ok) {
      return {
        ok: false,
        city: matched.name,
        error: `عدم دریافت اطلاعات جوی ${matched.name}`,
      };
    }

    const data = await res.json();
    const curr = data?.current;
    const daily = data?.daily;

    if (!curr) {
      return {
        ok: false,
        city: matched.name,
        error: `اطلاعات جوی ${matched.name} در دسترس نیست.`,
      };
    }

    const info = getWeatherInfo(curr.weather_code, curr.is_day);
    const todayMax = daily?.temperature_2m_max?.[0] !== undefined ? Math.round(daily.temperature_2m_max[0]) : Math.round(curr.temperature_2m);
    const todayMin = daily?.temperature_2m_min?.[0] !== undefined ? Math.round(daily.temperature_2m_min[0]) : Math.round(curr.temperature_2m);
    const rainProb = daily?.precipitation_probability_max?.[0] ?? 0;
    const uvIndex = daily?.uv_index_max?.[0] !== undefined ? Math.round(daily.uv_index_max[0]) : 0;

    const forecast = [];
    if (daily && Array.isArray(daily.time)) {
      for (let i = 0; i < Math.min(4, daily.time.length); i++) {
        const dateObj = new Date(daily.time[i] + 'T12:00:00Z');
        const dayLabel =
          i === 0
            ? 'امروز'
            : i === 1
            ? 'فردا'
            : PERSIAN_WEEKDAYS[dateObj.getUTCDay()] || daily.time[i];
        const fInfo = getWeatherInfo(daily.weather_code?.[i] ?? 0, 1);
        forecast.push({
          dayLabel,
          date: daily.time[i],
          icon: fInfo.icon,
          label: fInfo.label,
          maxTemp: Math.round(daily.temperature_2m_max?.[i] ?? 0),
          minTemp: Math.round(daily.temperature_2m_min?.[i] ?? 0),
          rainProb: daily.precipitation_probability_max?.[i] ?? 0,
        });
      }
    }

    return {
      ok: true,
      city: matched.name,
      temp: Math.round(curr.temperature_2m),
      feelsLike: Math.round(curr.apparent_temperature ?? curr.temperature_2m),
      humidity: curr.relative_humidity_2m ?? 0,
      windSpeed: Math.round(curr.wind_speed_10m ?? 0),
      precipitation: curr.precipitation ?? 0,
      todayMax,
      todayMin,
      rainProb,
      uvIndex,
      condition: info.label,
      icon: info.icon,
      isDay: Boolean(curr.is_day),
      forecast,
    };
  } catch (err) {
    return {
      ok: false,
      city: matched.name,
      error: err.message,
    };
  }
}

/**
 * Formatted Persian weather summary for Telegram Chat & Daily Morning Briefing
 */
export async function getWeather(cityName = 'تهران') {
  const w = await getWeatherDetails(cityName);
  if (!w.ok) {
    return `متاسفانه نتوانستم وضعیت آب و هوای ${w.city || cityName} را دریافت کنم.`;
  }

  let text =
    `وضعیت آب‌وهوای فعلی <b>${w.city}</b>:\n` +
    `• آسمان: ${w.condition} ${w.icon}\n` +
    `• دمای فعلی: <b>${toPersianDigits(w.temp)}°C</b> (دمای محسوس: ${toPersianDigits(w.feelsLike)}°C)\n` +
    `• کمینه و بیشینه امروز: ${toPersianDigits(w.todayMin)}° تا ${toPersianDigits(w.todayMax)}°\n` +
    `• رطوبت هوا: ${toPersianDigits(w.humidity)}٪ | احتمال بارش: ${toPersianDigits(w.rainProb)}٪\n` +
    `• سرعت باد: ${toPersianDigits(w.windSpeed)} کیلومتر بر ساعت`;

  if (w.forecast && w.forecast.length > 1) {
    const tom = w.forecast[1];
    text += `\n• پیش‌بینی فردا: ${tom.icon} ${tom.label} (${toPersianDigits(tom.minTemp)}° تا ${toPersianDigits(tom.maxTemp)}°)`;
  }

  return text;
}
