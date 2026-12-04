import React from 'react';
import { MapPin } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx, type AppLang } from '../lib/i18n';
import type { StructuredAddress } from '../types';
import {
  BD_DIVISIONS,
  getDistrictsForDivision,
  getUpazilasForDistrict,
  normalizeStructuredAddress,
} from '../lib/bdLocations';

interface AddressBlockProps {
  title: string;
  lang: AppLang;
  value: StructuredAddress;
  onChange: (next: StructuredAddress) => void;
  disabled?: boolean;
  compact?: boolean;
  twoColInner?: boolean;
  headerAction?: React.ReactNode;
}

const SingleAddressSelector: React.FC<AddressBlockProps> = ({
  title,
  lang,
  value,
  onChange,
  disabled = false,
  compact = false,
  twoColInner = false,
  headerAction,
}) => {
  const addr = normalizeStructuredAddress(value);
  const districts = getDistrictsForDivision(addr.division);
  const upazilas = getUpazilasForDistrict(addr.division, addr.district);

  const selectClass = `w-full bg-white border border-slate-300 rounded-lg ${
    compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-sm'
  } focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`;

  const inputClass = `w-full bg-white border border-slate-300 rounded-lg ${
    compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-sm'
  } focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed`;

  return (
    <div
      className={`rounded-xl border h-full flex flex-col ${
        disabled ? 'border-slate-200 bg-slate-50/70 opacity-85' : 'border-slate-200 bg-slate-50/60'
      } ${compact ? 'p-3' : 'p-3.5'}`}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#1877F2] shrink-0" />
          <p className="text-xs font-extrabold text-slate-800">{title}</p>
        </div>
        {headerAction}
      </div>

      <div
        className={`grid grid-cols-1 ${
          twoColInner ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
        } gap-2.5`}
      >
        {/* Division Dropdown */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {tx(lang, 'Division', 'বিভাগ')}
          </label>
          <select
            value={addr.division}
            disabled={disabled}
            onChange={(e) => {
              onChange({
                division: e.target.value,
                district: '',
                upazila: '',
                postOffice: addr.postOffice,
                village: addr.village,
              });
            }}
            className={selectClass}
          >
            <option value="">{tx(lang, 'Select Division', 'বিভাগ নির্বাচন করুন')}</option>
            {BD_DIVISIONS.map((div) => (
              <option key={div.value} value={div.value}>
                {lang === 'bn' ? div.bn : div.value}
              </option>
            ))}
          </select>
        </div>

        {/* District Dropdown */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {tx(lang, 'District', 'জেলা')}
          </label>
          <select
            value={addr.district}
            disabled={disabled || !addr.division}
            onChange={(e) => {
              onChange({
                ...addr,
                district: e.target.value,
                upazila: '',
              });
            }}
            className={selectClass}
          >
            <option value="">{tx(lang, 'Select District', 'জেলা নির্বাচন করুন')}</option>
            {districts.map((dist) => (
              <option key={dist.value} value={dist.value}>
                {lang === 'bn' ? dist.bn : dist.value}
              </option>
            ))}
          </select>
        </div>

        {/* Upazila / Sub-District Dropdown */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {tx(lang, 'Upazila', 'উপজেলা')}
          </label>
          <select
            value={addr.upazila}
            disabled={disabled || !addr.district}
            onChange={(e) => {
              onChange({
                ...addr,
                upazila: e.target.value,
              });
            }}
            className={selectClass}
          >
            <option value="">{tx(lang, 'Select Upazila', 'উপজেলা নির্বাচন করুন')}</option>
            {upazilas.map((up) => (
              <option key={up.value} value={up.value}>
                {lang === 'bn' ? up.bn : up.value}
              </option>
            ))}
          </select>
        </div>

        {/* Post Office Manual Text Input */}
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {tx(lang, 'Post Office', 'ডাকঘর')}
          </label>
          <input
            type="text"
            value={addr.postOffice}
            disabled={disabled}
            onChange={(e) => onChange({ ...addr, postOffice: e.target.value })}
            placeholder={tx(lang, 'Enter Post Office name', 'ডাকঘরের নাম লিখুন')}
            maxLength={100}
            className={inputClass}
          />
        </div>

        {/* Village / Area Manual Text Input */}
        <div className={twoColInner ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-2'}>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {tx(lang, 'Village / Area', 'গ্রাম / মহল্লা')}
          </label>
          <input
            type="text"
            value={addr.village}
            disabled={disabled}
            onChange={(e) => onChange({ ...addr, village: e.target.value })}
            placeholder={tx(
              lang,
              'Enter Village, House, or Area name',
              'গ্রাম, মহল্লা বা বাড়ির ঠিকানা লিখুন'
            )}
            maxLength={160}
            className={inputClass}
          />
        </div>
      </div>
    </div>
  );
};

interface AddressFieldsGroupProps {
  presentAddress: StructuredAddress;
  permanentAddress: StructuredAddress;
  sameAsPresent: boolean;
  onChangePresent: (next: StructuredAddress) => void;
  onChangePermanent: (next: StructuredAddress) => void;
  onToggleSameAsPresent: (same: boolean) => void;
  compact?: boolean;
  sideBySide?: boolean;
}

export const AddressFieldsGroup: React.FC<AddressFieldsGroupProps> = ({
  presentAddress,
  permanentAddress,
  sameAsPresent,
  onChangePresent,
  onChangePermanent,
  onToggleSameAsPresent,
  compact = false,
  sideBySide = false,
}) => {
  const { language } = useSchool();

  const handlePresentChange = (next: StructuredAddress) => {
    onChangePresent(next);
    if (sameAsPresent) {
      onChangePermanent({ ...next });
    }
  };

  const handleSameToggle = (checked: boolean) => {
    onToggleSameAsPresent(checked);
    if (checked) {
      onChangePermanent({ ...normalizeStructuredAddress(presentAddress) });
    }
  };

  if (sideBySide) {
    return (
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch">
          <SingleAddressSelector
            title={tx(language, 'Present Address (বর্তমান ঠিকানা)', 'বর্তমান ঠিকানা (Present Address)')}
            lang={language}
            value={presentAddress}
            onChange={handlePresentChange}
            compact={compact}
            twoColInner
          />

          <SingleAddressSelector
            title={tx(language, 'Permanent Address (স্থায়ী ঠিকানা)', 'স্থায়ী ঠিকানা (Permanent Address)')}
            lang={language}
            value={sameAsPresent ? presentAddress : permanentAddress}
            onChange={onChangePermanent}
            disabled={sameAsPresent}
            compact={compact}
            twoColInner
            headerAction={
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sameAsPresent}
                  onChange={(e) => handleSameToggle(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-blue-300 text-[#1877F2] focus:ring-blue-500"
                />
                <span className="text-[11px] font-bold text-blue-900">
                  {tx(language, 'Same as Present', 'বর্তমান ঠিকানার মতোই')}
                </span>
              </label>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <SingleAddressSelector
        title={tx(language, 'Present Address', 'বর্তমান ঠিকানা')}
        lang={language}
        value={presentAddress}
        onChange={handlePresentChange}
        compact={compact}
      />

      <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-blue-50/70 border border-blue-200 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={sameAsPresent}
          onChange={(e) => handleSameToggle(e.target.checked)}
          className="w-4 h-4 rounded border-blue-300 text-[#1877F2] focus:ring-blue-500"
        />
        <span className="text-xs font-bold text-blue-900">
          {tx(language, 'Same as Present Address', 'বর্তমান ও স্থায়ী ঠিকানা একই')}
        </span>
      </label>

      <SingleAddressSelector
        title={tx(language, 'Permanent Address', 'স্থায়ী ঠিকানা')}
        lang={language}
        value={sameAsPresent ? presentAddress : permanentAddress}
        onChange={onChangePermanent}
        disabled={sameAsPresent}
        compact={compact}
      />
    </div>
  );
};
