/**
 * weather.js — Fast, keyless weather tool via Open-Meteo
 */
import { fetch } from 'sdk';

const CITY_COORDINATES = {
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
  'کیش': { lat: 26.5578, lon: 54.0194, name: 'کیش' },
};

function getWeatherDescription(code) {
  if (code === 0) return 'آسمان صاف و آفتابی ☀️';
  if ([1, 2, 3].includes(code)) return 'قسمتی ابری تا نیمه‌ابری ⛅';
  if ([45, 48].includes(code)) return 'مه‌آلود 🌫';
  if ([51, 53, 55].includes(code)) return 'باران نم‌نم و ملایم 🌦';
  if ([61, 63, 65].includes(code)) return 'بارندگی باران 🌧';
  if ([71, 73, 75].includes(code)) return 'بارش برف ❄️';
  if ([80, 81, 82].includes(code)) return 'رگبار شدید باران ⛈';
  if ([95, 96, 99].includes(code)) return 'رعد و برق و طوفان ⚡';
  return 'شرایط جوی متغیر';
}

export async function getWeather(cityName = 'تهران') {
  const cleanCity = (cityName || 'تهران').trim();
  const matched = CITY_COORDINATES[cleanCity] || CITY_COORDINATES['تهران'];

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${matched.lat}&longitude=${matched.lon}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m`;
    const res = await fetch(url);
    if (!res.ok) {
      return `متاسفانه نتوانستم وضعیت آب و هوای ${matched.name} را دریافت کنم.`;
    }
    const data = await res.json();
    const curr = data?.current;
    if (!curr) {
      return `اطلاعات جوی ${matched.name} در دسترس نیست.`;
    }

    const temp = Math.round(curr.temperature_2m);
    const desc = getWeatherDescription(curr.weather_code);
    const wind = Math.round(curr.wind_speed_10m);
    const humidity = curr.relative_humidity_2m;

    return `وضعیت آب و هوای فعلی ${matched.name}:\n• وضعیت: ${desc}\n• دمای هوا: ${temp} درجه سانتی‌گراد\n• رطوبت هوا: ${humidity}٪\n• سرعت باد: ${wind} کیلومتر بر ساعت`;
  } catch (err) {
    return `خطا در دریافت وضعیت آب و هوا: ${err.message}`;
  }
}
