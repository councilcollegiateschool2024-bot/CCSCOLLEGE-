import type { StructuredAddress } from '../types';

export interface BdLocationOption {
  value: string;
  bn: string;
}

export interface BdDistrictSpec {
  value: string;
  bn: string;
  upazilas: BdLocationOption[];
}

export interface BdDivisionSpec {
  value: string;
  bn: string;
  districts: BdDistrictSpec[];
}

export const BD_DIVISIONS: BdDivisionSpec[] = [
  {
    value: 'Rangpur',
    bn: 'রংপুর',
    districts: [
      {
        value: 'Thakurgaon',
        bn: 'ঠাকুরগাঁও',
        upazilas: [
          { value: 'Ranishankail', bn: 'রানীসংকৈল' },
          { value: 'Thakurgaon Sadar', bn: 'ঠাকুরগাঁও সদর' },
          { value: 'Baliadangi', bn: 'বালিয়াডাঙ্গী' },
          { value: 'Haripur', bn: 'হরিপুর' },
          { value: 'Pirganj', bn: 'পীরগঞ্জ' },
        ],
      },
      {
        value: 'Dinajpur',
        bn: 'দিনাজপুর',
        upazilas: [
          { value: 'Dinajpur Sadar', bn: 'দিনাজপুর সদর' },
          { value: 'Birampur', bn: 'বিরামপুর' },
          { value: 'Birganj', bn: 'বীরগঞ্জ' },
          { value: 'Biral', bn: 'বিরল' },
          { value: 'Bochaganj', bn: 'বোচাগঞ্জ' },
          { value: 'Chirirbandar', bn: 'চিরিরবন্দর' },
          { value: 'Fulbari', bn: 'ফুলবাড়ী' },
          { value: 'Ghoraghat', bn: 'ঘোড়াঘাট' },
          { value: 'Hakimpur', bn: 'হাকিমপুর' },
          { value: 'Kaharole', bn: 'কাহারোল' },
          { value: 'Khansama', bn: 'খানসামা' },
          { value: 'Nawabganj', bn: 'নবাবগঞ্জ' },
          { value: 'Parbatipur', bn: 'পার্বতীপুর' },
        ],
      },
      {
        value: 'Panchagarh',
        bn: 'পঞ্চগড়',
        upazilas: [
          { value: 'Panchagarh Sadar', bn: 'পঞ্চগড় সদর' },
          { value: 'Atwari', bn: 'আটোয়ারী' },
          { value: 'Boda', bn: 'বোদা' },
          { value: 'Debiganj', bn: 'দেবীগঞ্জ' },
          { value: 'Tetulia', bn: 'তেঁতুলিয়া' },
        ],
      },
      {
        value: 'Nilphamari',
        bn: 'নীলফামারী',
        upazilas: [
          { value: 'Nilphamari Sadar', bn: 'নীলফামারী সদর' },
          { value: 'Dimla', bn: 'ডিমলা' },
          { value: 'Domar', bn: 'ডোমার' },
          { value: 'Jaldhaka', bn: 'জলঢাকা' },
          { value: 'Kishoreganj', bn: 'কিশোরগঞ্জ' },
          { value: 'Saidpur', bn: 'সৈয়দপুর' },
        ],
      },
      {
        value: 'Rangpur',
        bn: 'রংপুর',
        upazilas: [
          { value: 'Rangpur Sadar', bn: 'রংপুর সদর' },
          { value: 'Badarganj', bn: 'বদরগঞ্জ' },
          { value: 'Gangachara', bn: 'গংগাচড়া' },
          { value: 'Kaunia', bn: 'কাউনিয়া' },
          { value: 'Mithapukur', bn: 'মিঠাপুকুর' },
          { value: 'Pirgachha', bn: 'পীরগাছা' },
          { value: 'Pirganj', bn: 'পীরগঞ্জ' },
          { value: 'Taraganj', bn: 'তারাগঞ্জ' },
        ],
      },
      {
        value: 'Lalmonirhat',
        bn: 'লালমনিরহাট',
        upazilas: [
          { value: 'Lalmonirhat Sadar', bn: 'লালমনিরহাট সদর' },
          { value: 'Aditmari', bn: 'আদিতমারী' },
          { value: 'Hatibandha', bn: 'হাতীবান্ধা' },
          { value: 'Kaliganj', bn: 'কালীগঞ্জ' },
          { value: 'Patgram', bn: 'পাটগ্রাম' },
        ],
      },
      {
        value: 'Kurigram',
        bn: 'কুড়িগ্রাম',
        upazilas: [
          { value: 'Kurigram Sadar', bn: 'কুড়িগ্রাম সদর' },
          { value: 'Bhurungamari', bn: 'ভুরুঙ্গামারী' },
          { value: 'Char Rajibpur', bn: 'চর রাজিবপুর' },
          { value: 'Chilmari', bn: 'চিলমারী' },
          { value: 'Nageshwari', bn: 'নাগেশ্বরী' },
          { value: 'Phulbari', bn: 'ফুলবাড়ী' },
          { value: 'Rajarhat', bn: 'রাজারহাট' },
          { value: 'Raomari', bn: 'রৌমারী' },
          { value: 'Ulipur', bn: 'উলিপুর' },
        ],
      },
      {
        value: 'Gaibandha',
        bn: 'গাইবান্ধা',
        upazilas: [
          { value: 'Gaibandha Sadar', bn: 'গাইবান্ধা সদর' },
          { value: 'Fulchhari', bn: 'ফুলছড়ি' },
          { value: 'Gobindaganj', bn: 'গোবিন্দগঞ্জ' },
          { value: 'Palashbari', bn: 'পলাশবাড়ী' },
          { value: 'Sadullapur', bn: 'সাদুল্লাপুর' },
          { value: 'Saghata', bn: 'সাঘাটা' },
          { value: 'Sundarganj', bn: 'সুন্দরগঞ্জ' },
        ],
      },
    ],
  },
  {
    value: 'Dhaka',
    bn: 'ঢাকা',
    districts: [
      {
        value: 'Dhaka',
        bn: 'ঢাকা',
        upazilas: [
          { value: 'Dhanmondi', bn: 'ধানমন্ডি' },
          { value: 'Gulshan', bn: 'গুলশান' },
          { value: 'Mirpur', bn: 'মিরপুর' },
          { value: 'Uttara', bn: 'উত্তরা' },
          { value: 'Motijheel', bn: 'মতিঝিল' },
          { value: 'Savar', bn: 'সাভার' },
          { value: 'Dhamrai', bn: 'ধামরাই' },
          { value: 'Keraniganj', bn: 'কেরানীগঞ্জ' },
          { value: 'Dohar', bn: 'দোহার' },
          { value: 'Nawabganj', bn: 'নবাবগঞ্জ' },
        ],
      },
      {
        value: 'Gazipur',
        bn: 'গাজীপুর',
        upazilas: [
          { value: 'Gazipur Sadar', bn: 'গাজীপুর সদর' },
          { value: 'Kaliakair', bn: 'কালিয়াকৈর' },
          { value: 'Kaliganj', bn: 'কালীগঞ্জ' },
          { value: 'Kapasia', bn: 'কাপাসিয়া' },
          { value: 'Sreepur', bn: 'শ্রীপুর' },
        ],
      },
      {
        value: 'Narayanganj',
        bn: 'নারায়ণগঞ্জ',
        upazilas: [
          { value: 'Narayanganj Sadar', bn: 'নারায়ণগঞ্জ সদর' },
          { value: 'Araihazar', bn: 'আড়াইহাজার' },
          { value: 'Bandar', bn: 'বন্দর' },
          { value: 'Rupganj', bn: 'রূপগঞ্জ' },
          { value: 'Sonargaon', bn: 'সোনারগাঁও' },
        ],
      },
      {
        value: 'Tangail',
        bn: 'টাঙ্গাইল',
        upazilas: [
          { value: 'Tangail Sadar', bn: 'টাঙ্গাইল সদর' },
          { value: 'Basail', bn: 'বাসাইল' },
          { value: 'Bhuapur', bn: 'ভূঞাপুর' },
          { value: 'Delduar', bn: 'দেলদুয়ার' },
          { value: 'Ghatail', bn: 'ঘাটাইল' },
          { value: 'Gopalpur', bn: 'গোপালপুর' },
          { value: 'Kalihati', bn: 'কালিহাতী' },
          { value: 'Madhupur', bn: 'মধুপুর' },
          { value: 'Mirzapur', bn: 'মির্জাপুর' },
          { value: 'Nagarpur', bn: 'নাগরপুর' },
          { value: 'Sakhipur', bn: 'সখিপুর' },
        ],
      },
      {
        value: 'Narsingdi',
        bn: 'নরসিংদী',
        upazilas: [
          { value: 'Narsingdi Sadar', bn: 'নরসিংদী সদর' },
          { value: 'Belabo', bn: 'বেলাব' },
          { value: 'Monohardi', bn: 'মনোহরদী' },
          { value: 'Palash', bn: 'পলাশ' },
          { value: 'Raipura', bn: 'রায়পুরা' },
          { value: 'Shibpur', bn: 'শিবপুর' },
        ],
      },
      {
        value: 'Manikganj',
        bn: 'মানিকগঞ্জ',
        upazilas: [
          { value: 'Manikganj Sadar', bn: 'মানিকগঞ্জ সদর' },
          { value: 'Daulatpur', bn: 'দৌলতপুর' },
          { value: 'Ghior', bn: 'ঘিওর' },
          { value: 'Harirampur', bn: 'হরিরামপুর' },
          { value: 'Saturia', bn: 'সাটুরিয়া' },
          { value: 'Shivalaya', bn: 'শিবালয়' },
          { value: 'Singair', bn: 'সিংগাইর' },
        ],
      },
      {
        value: 'Munshiganj',
        bn: 'মুন্সিগঞ্জ',
        upazilas: [
          { value: 'Munshiganj Sadar', bn: 'মুন্সিগঞ্জ সদর' },
          { value: 'Gazaria', bn: 'গজারিয়া' },
          { value: 'Lohajang', bn: 'লৌহজং' },
          { value: 'Sirajdikhan', bn: 'সিরাজদিখান' },
          { value: 'Sreenagar', bn: 'শ্রীনগর' },
          { value: 'Tongibari', bn: 'টংগীবাড়ী' },
        ],
      },
      {
        value: 'Faridpur',
        bn: 'ফরিদপুর',
        upazilas: [
          { value: 'Faridpur Sadar', bn: 'ফরিদপুর সদর' },
          { value: 'Alfadanga', bn: 'আলফাডাঙ্গা' },
          { value: 'Bhanga', bn: 'ভাঙ্গা' },
          { value: 'Boalmari', bn: 'বোয়ালমারী' },
          { value: 'Charbhadrasan', bn: 'চরভদ্রাসন' },
          { value: 'Madhukhali', bn: 'মধুখালী' },
          { value: 'Nagarkanda', bn: 'নগরকান্দা' },
          { value: 'Sadarpur', bn: 'সদরপুর' },
          { value: 'Saltha', bn: 'সালথা' },
        ],
      },
      {
        value: 'Gopalganj',
        bn: 'গোপালগঞ্জ',
        upazilas: [
          { value: 'Gopalganj Sadar', bn: 'গোপালগঞ্জ সদর' },
          { value: 'Kashiani', bn: 'কাশিয়ানী' },
          { value: 'Kotalipara', bn: 'কোটালীপাড়া' },
          { value: 'Muksudpur', bn: 'মুকসুদপুর' },
          { value: 'Tungipara', bn: 'টুঙ্গিপাড়া' },
        ],
      },
      {
        value: 'Madaripur',
        bn: 'মাদারীপুর',
        upazilas: [
          { value: 'Madaripur Sadar', bn: 'মাদারীপুর সদর' },
          { value: 'Kalkini', bn: 'কালকিনি' },
          { value: 'Rajoir', bn: 'রাজৈর' },
          { value: 'Shibchar', bn: 'শিবচর' },
        ],
      },
      {
        value: 'Rajbari',
        bn: 'রাজবাড়ী',
        upazilas: [
          { value: 'Rajbari Sadar', bn: 'রাজবাড়ী সদর' },
          { value: 'Baliakandi', bn: 'বালিয়াকান্দি' },
          { value: 'Goalandaghat', bn: 'গোয়ালন্দ' },
          { value: 'Kalukhali', bn: 'কালুখালী' },
          { value: 'Pangsha', bn: 'পাংশা' },
        ],
      },
      {
        value: 'Shariatpur',
        bn: 'শরীয়তপুর',
        upazilas: [
          { value: 'Shariatpur Sadar', bn: 'শরীয়তপুর সদর' },
          { value: 'Bhedarganj', bn: 'ভেদরগঞ্জ' },
          { value: 'Damudya', bn: 'ডামুড্যা' },
          { value: 'Gosairhat', bn: 'গোসাইরহাট' },
          { value: 'Naria', bn: 'নড়িয়া' },
          { value: 'Zajira', bn: 'জাজিরা' },
        ],
      },
      {
        value: 'Kishoreganj',
        bn: 'কিশোরগঞ্জ',
        upazilas: [
          { value: 'Kishoreganj Sadar', bn: 'কিশোরগঞ্জ সদর' },
          { value: 'Austagram', bn: 'অষ্টগ্রাম' },
          { value: 'Bajitpur', bn: 'বাজিতপুর' },
          { value: 'Bhairab', bn: 'ভৈরব' },
          { value: 'Hossainpur', bn: 'হোসেনপুর' },
          { value: 'Itna', bn: 'ইটনা' },
          { value: 'Karimganj', bn: 'করিমগঞ্জ' },
          { value: 'Katiadi', bn: 'কটিয়াদী' },
          { value: 'Kuliarchar', bn: 'কুলিয়ারচর' },
          { value: 'Mithamain', bn: 'মিঠামইন' },
          { value: 'Nikli', bn: 'নিকলী' },
          { value: 'Pakundia', bn: 'পাকুন্দিয়া' },
          { value: 'Tarail', bn: 'তাড়াইল' },
        ],
      },
    ],
  },
  {
    value: 'Rajshahi',
    bn: 'রাজশাহী',
    districts: [
      {
        value: 'Rajshahi',
        bn: 'রাজশাহী',
        upazilas: [
          { value: 'Boalia', bn: 'বোয়ালিয়া' },
          { value: 'Bagha', bn: 'বাঘা' },
          { value: 'Bagmara', bn: 'বাগমারা' },
          { value: 'Charghat', bn: 'চারঘাট' },
          { value: 'Durgapur', bn: 'দুর্গাপুর' },
          { value: 'Godagari', bn: 'গোদাগাড়ী' },
          { value: 'Mohanpur', bn: 'মোহনপুর' },
          { value: 'Paba', bn: 'পবা' },
          { value: 'Puthia', bn: 'পুঠিয়া' },
          { value: 'Tanore', bn: 'তানোর' },
        ],
      },
      {
        value: 'Bogura',
        bn: 'বগুড়া',
        upazilas: [
          { value: 'Bogura Sadar', bn: 'বগুড়া সদর' },
          { value: 'Adamdighi', bn: 'আদমদীঘি' },
          { value: 'Dhunat', bn: 'ধুনট' },
          { value: 'Dhupchanchia', bn: 'দুপচাঁচিয়া' },
          { value: 'Gabtali', bn: 'গাবতলী' },
          { value: 'Kahaloo', bn: 'কাহালু' },
          { value: 'Nandigram', bn: 'নন্দীগ্রাম' },
          { value: 'Sariakandi', bn: 'সারিয়াকান্দি' },
          { value: 'Shajahanpur', bn: 'শাজাহানপুর' },
          { value: 'Sherpur', bn: 'শেরপুর' },
          { value: 'Shibganj', bn: 'শিবগঞ্জ' },
          { value: 'Sonatala', bn: 'সোনাতলা' },
        ],
      },
      {
        value: 'Pabna',
        bn: 'পাবনা',
        upazilas: [
          { value: 'Pabna Sadar', bn: 'পাবনা সদর' },
          { value: 'Atgharia', bn: 'আটঘরিয়া' },
          { value: 'Bera', bn: 'বেড়া' },
          { value: 'Bhangura', bn: 'ভাঙ্গুড়া' },
          { value: 'Chatmohar', bn: 'চাটমোহর' },
          { value: 'Faridpur', bn: 'ফরিদপুর' },
          { value: 'Ishwardi', bn: 'ঈশ্বরদী' },
          { value: 'Santhia', bn: 'সাঁথিয়া' },
          { value: 'Sujanagar', bn: 'সুজানগর' },
        ],
      },
      {
        value: 'Sirajganj',
        bn: 'সিরাজগঞ্জ',
        upazilas: [
          { value: 'Sirajganj Sadar', bn: 'সিরাজগঞ্জ সদর' },
          { value: 'Belkuchi', bn: 'বেলকুচি' },
          { value: 'Chauhali', bn: 'চৌহালী' },
          { value: 'Kamarkhanda', bn: 'কামারখন্দ' },
          { value: 'Kazipur', bn: 'কাজীপুর' },
          { value: 'Raiganj', bn: 'রায়গঞ্জ' },
          { value: 'Shahjadpur', bn: 'শাহজাদপুর' },
          { value: 'Tarash', bn: 'তাড়াশ' },
          { value: 'Ullahpara', bn: 'উল্লাপাড়া' },
        ],
      },
      {
        value: 'Natore',
        bn: 'নাটোর',
        upazilas: [
          { value: 'Natore Sadar', bn: 'নাটোর সদর' },
          { value: 'Bagatipara', bn: 'বাগাতিপাড়া' },
          { value: 'Baraigram', bn: 'বড়াইগ্রাম' },
          { value: 'Gurudaspur', bn: 'গুরুদাসপুর' },
          { value: 'Lalpur', bn: 'লালপুর' },
          { value: 'Singra', bn: 'সিংড়া' },
        ],
      },
      {
        value: 'Naogaon',
        bn: 'নওগাঁ',
        upazilas: [
          { value: 'Naogaon Sadar', bn: 'নওগাঁ সদর' },
          { value: 'Atrai', bn: 'আত্রাই' },
          { value: 'Badalgachhi', bn: 'বদলগাছী' },
          { value: 'Dhamoirhat', bn: 'ধামইরহাট' },
          { value: 'Manda', bn: 'মান্দা' },
          { value: 'Mohadevpur', bn: 'মহাদেবপুর' },
          { value: 'Niamatpur', bn: 'নিয়ামতপুর' },
          { value: 'Patnitala', bn: 'পত্নীতলা' },
          { value: 'Porsha', bn: 'পোরশা' },
          { value: 'Raninagar', bn: 'রাণীনগর' },
          { value: 'Sapahar', bn: 'সাপাহার' },
        ],
      },
      {
        value: 'Chapainawabganj',
        bn: 'চাঁপাইনবাবগঞ্জ',
        upazilas: [
          { value: 'Chapainawabganj Sadar', bn: 'চাঁপাইনবাবগঞ্জ সদর' },
          { value: 'Bholahat', bn: 'ভোলাহাট' },
          { value: 'Gomastapur', bn: 'গোমস্তাপুর' },
          { value: 'Nachole', bn: 'নাচোল' },
          { value: 'Shibganj', bn: 'শিবগঞ্জ' },
        ],
      },
      {
        value: 'Joypurhat',
        bn: 'জয়পুরহাট',
        upazilas: [
          { value: 'Joypurhat Sadar', bn: 'জয়পুরহাট সদর' },
          { value: 'Akkelpur', bn: 'আক্কেলপুর' },
          { value: 'Kalai', bn: 'কালাই' },
          { value: 'Khetlal', bn: 'ক্ষেতলাল' },
          { value: 'Panchbibi', bn: 'পাঁচবিবি' },
        ],
      },
    ],
  },
  {
    value: 'Chattogram',
    bn: 'চট্টগ্রাম',
    districts: [
      {
        value: 'Chattogram',
        bn: 'চট্টগ্রাম',
        upazilas: [
          { value: 'Kotwali', bn: 'কোতোয়ালী' },
          { value: 'Anwara', bn: 'আনোয়ারা' },
          { value: 'Banshkhali', bn: 'বাঁশখালী' },
          { value: 'Boalkhali', bn: 'বোয়ালখালী' },
          { value: 'Chandanaish', bn: 'চন্দনাইশ' },
          { value: 'Fatikchhari', bn: 'ফটিকছড়ি' },
          { value: 'Hathazari', bn: 'হাটহাজারী' },
          { value: 'Lohagara', bn: 'লোহাগাড়া' },
          { value: 'Mirsharai', bn: 'মীরসরাই' },
          { value: 'Patiya', bn: 'পটিয়া' },
          { value: 'Rangunia', bn: 'রাঙ্গুনিয়া' },
          { value: 'Raozan', bn: 'রাউজান' },
          { value: 'Sandwip', bn: 'সন্দ্বীপ' },
          { value: 'Satkania', bn: 'সাতকানিয়া' },
          { value: 'Sitakunda', bn: 'সীতাকুণ্ড' },
        ],
      },
      {
        value: "Cox's Bazar",
        bn: 'কক্সবাজার',
        upazilas: [
          { value: "Cox's Bazar Sadar", bn: 'কক্সবাজার সদর' },
          { value: 'Chakaria', bn: 'চকরিয়া' },
          { value: 'Kutubdia', bn: 'কুতুবদিয়া' },
          { value: 'Maheshkhali', bn: 'মহেশখালী' },
          { value: 'Pekua', bn: 'পেকুয়া' },
          { value: 'Ramu', bn: 'রামু' },
          { value: 'Teknaf', bn: 'টেকনাফ' },
          { value: 'Ukhia', bn: 'উখিয়া' },
        ],
      },
      {
        value: 'Cumilla',
        bn: 'কুমিল্লা',
        upazilas: [
          { value: 'Cumilla Sadar', bn: 'কুমিল্লা সদর' },
          { value: 'Barura', bn: 'বরুড়া' },
          { value: 'Brahmanpara', bn: 'ব্রাহ্মণপাড়া' },
          { value: 'Burichang', bn: 'বুড়িচং' },
          { value: 'Chandina', bn: 'চান্দিনা' },
          { value: 'Chauddagram', bn: 'চৌদ্দগ্রাম' },
          { value: 'Daudkandi', bn: 'দাউদকান্দি' },
          { value: 'Debidwar', bn: 'দেবিদ্বার' },
          { value: 'Homna', bn: 'হোমনা' },
          { value: 'Laksam', bn: 'লাকসাম' },
          { value: 'Muradnagar', bn: 'মুরাদনগর' },
          { value: 'Nangalkot', bn: 'নাঙ্গলকোট' },
        ],
      },
      {
        value: 'Feni',
        bn: 'ফেনী',
        upazilas: [
          { value: 'Feni Sadar', bn: 'ফেনী সদর' },
          { value: 'Chhagalnaiya', bn: 'ছাগলনাইয়া' },
          { value: 'Daganbhuiyan', bn: 'দাগনভূঞা' },
          { value: 'Fulgazi', bn: 'ফুলগাজী' },
          { value: 'Parshuram', bn: 'পরশুরাম' },
          { value: 'Sonagazi', bn: 'সোনাগাজী' },
        ],
      },
      {
        value: 'Noakhali',
        bn: 'নোয়াখালী',
        upazilas: [
          { value: 'Noakhali Sadar', bn: 'নোয়াখালী সদর' },
          { value: 'Begumganj', bn: 'বেগমগঞ্জ' },
          { value: 'Chatkhil', bn: 'চাটখিল' },
          { value: 'Companiganj', bn: 'কোম্পানীগঞ্জ' },
          { value: 'Hatiya', bn: 'হাতিয়া' },
          { value: 'Senbagh', bn: 'সেনবাগ' },
          { value: 'Sonaimuri', bn: 'সোনাইমুড়ী' },
          { value: 'Subarnachar', bn: 'সুবর্ণচর' },
        ],
      },
      {
        value: 'Lakshmipur',
        bn: 'লক্ষ্মীপুর',
        upazilas: [
          { value: 'Lakshmipur Sadar', bn: 'লক্ষ্মীপুর সদর' },
          { value: 'Kamalnagar', bn: 'কমলনগর' },
          { value: 'Raipur', bn: 'রায়পুর' },
          { value: 'Ramganj', bn: 'রামগঞ্জ' },
          { value: 'Ramgati', bn: 'রামগতি' },
        ],
      },
      {
        value: 'Chandpur',
        bn: 'চাঁদপুর',
        upazilas: [
          { value: 'Chandpur Sadar', bn: 'চাঁদপুর সদর' },
          { value: 'Faridganj', bn: 'ফরিদগঞ্জ' },
          { value: 'Haimchar', bn: 'হাইমচর' },
          { value: 'Haziganj', bn: 'হাজীগঞ্জ' },
          { value: 'Kachua', bn: 'কচুয়া' },
          { value: 'Matlab Dakshin', bn: 'মতলব দক্ষিণ' },
          { value: 'Matlab Uttar', bn: 'মতলব উত্তর' },
          { value: 'Shahrasti', bn: 'শাহরাস্তি' },
        ],
      },
      {
        value: 'Brahmanbaria',
        bn: 'ব্রাহ্মণবাড়িয়া',
        upazilas: [
          { value: 'Brahmanbaria Sadar', bn: 'ব্রাহ্মণবাড়িয়া সদর' },
          { value: 'Akhaura', bn: 'আখাউড়া' },
          { value: 'Ashuganj', bn: 'আশুগঞ্জ' },
          { value: 'Bancharampur', bn: 'বাঞ্ছারামপুর' },
          { value: 'Kasba', bn: 'কসবা' },
          { value: 'Nabinagar', bn: 'নবীনগর' },
          { value: 'Nasirnagar', bn: 'নাসিরনগর' },
          { value: 'Sarail', bn: 'সরাইল' },
        ],
      },
      {
        value: 'Rangamati',
        bn: 'রাঙ্গামাটি',
        upazilas: [
          { value: 'Rangamati Sadar', bn: 'রাঙ্গামাটি সদর' },
          { value: 'Baghaichhari', bn: 'বাঘাইছড়ি' },
          { value: 'Barkal', bn: 'বরকল' },
          { value: 'Kaptai', bn: 'কাপ্তাই' },
          { value: 'Langadu', bn: 'লংগদু' },
        ],
      },
      {
        value: 'Khagrachhari',
        bn: 'খাগড়াছড়ি',
        upazilas: [
          { value: 'Khagrachhari Sadar', bn: 'খাগড়াছড়ি সদর' },
          { value: 'Dighinala', bn: 'দীঘিনালা' },
          { value: 'Lakshmichhari', bn: 'লক্ষ্মীছড়ি' },
          { value: 'Matiranga', bn: 'মাটিরাঙ্গা' },
          { value: 'Panchhari', bn: 'পানছড়ি' },
          { value: 'Ramgarh', bn: 'রামগড়' },
        ],
      },
      {
        value: 'Bandarban',
        bn: 'বান্দরবান',
        upazilas: [
          { value: 'Bandarban Sadar', bn: 'বান্দরবান সদর' },
          { value: 'Alikadam', bn: 'আলীকদম' },
          { value: 'Lama', bn: 'লামা' },
          { value: 'Naikhongchhari', bn: 'নাইক্ষ্যংছড়ি' },
          { value: 'Ruma', bn: 'রুমা' },
          { value: 'Thanchi', bn: 'থানচি' },
        ],
      },
    ],
  },
  {
    value: 'Khulna',
    bn: 'খুলনা',
    districts: [
      {
        value: 'Khulna',
        bn: 'খুলনা',
        upazilas: [
          { value: 'Khulna Sadar', bn: 'খুলনা সদর' },
          { value: 'Batiaghata', bn: 'বটিয়াঘাটা' },
          { value: 'Dacope', bn: 'দাকোপ' },
          { value: 'Dighalia', bn: 'দিঘলিয়া' },
          { value: 'Dumuria', bn: 'ডুমুরিয়া' },
          { value: 'Koyra', bn: 'কয়রা' },
          { value: 'Paikgachha', bn: 'পাইকগাছা' },
          { value: 'Phultala', bn: 'ফুলতলা' },
          { value: 'Rupsha', bn: 'রূপসা' },
          { value: 'Terokhada', bn: 'তেরখাদা' },
        ],
      },
      {
        value: 'Jashore',
        bn: 'যশোর',
        upazilas: [
          { value: 'Jashore Sadar', bn: 'যশোর সদর' },
          { value: 'Abhaynagar', bn: 'অভয়নগর' },
          { value: 'Bagherpara', bn: 'বাঘারপাড়া' },
          { value: 'Chaugachha', bn: 'চৌগাছা' },
          { value: 'Jhikargachha', bn: 'ঝিকরগাছা' },
          { value: 'Keshabpur', bn: 'কেশবপুর' },
          { value: 'Manirampur', bn: 'মণিরামপুর' },
          { value: 'Sharsha', bn: 'শার্শা' },
        ],
      },
      {
        value: 'Satkhira',
        bn: 'সাতক্ষীরা',
        upazilas: [
          { value: 'Satkhira Sadar', bn: 'সাতক্ষীরা সদর' },
          { value: 'Assasuni', bn: 'আশাশুনি' },
          { value: 'Debhata', bn: 'দেবহাটা' },
          { value: 'Kalaroa', bn: 'কলারোয়া' },
          { value: 'Kaliganj', bn: 'কালীগঞ্জ' },
          { value: 'Shyamnagar', bn: 'শ্যামনগর' },
          { value: 'Tala', bn: 'তালা' },
        ],
      },
      {
        value: 'Bagerhat',
        bn: 'বাগেরহাট',
        upazilas: [
          { value: 'Bagerhat Sadar', bn: 'বাগেরহাট সদর' },
          { value: 'Chitalmari', bn: 'চিতলমারী' },
          { value: 'Fakirhat', bn: 'ফকিরহাট' },
          { value: 'Kachua', bn: 'কচুয়া' },
          { value: 'Mollahat', bn: 'মোল্লাহাট' },
          { value: 'Mongla', bn: 'মোংলা' },
          { value: 'Morrelganj', bn: 'মোড়েলগঞ্জ' },
          { value: 'Rampal', bn: 'রামপাল' },
          { value: 'Sarankhola', bn: 'শরণখোলা' },
        ],
      },
      {
        value: 'Kushtia',
        bn: 'কুষ্টিয়া',
        upazilas: [
          { value: 'Kushtia Sadar', bn: 'কুষ্টিয়া সদর' },
          { value: 'Bheramara', bn: 'ভেড়ামারা' },
          { value: 'Daulatpur', bn: 'দৌলতপুর' },
          { value: 'Khoksa', bn: 'খোকসা' },
          { value: 'Kumarkhali', bn: 'কুমারখালী' },
          { value: 'Mirpur', bn: 'মিরপুর' },
        ],
      },
      {
        value: 'Jhenaidah',
        bn: 'ঝিনাইদহ',
        upazilas: [
          { value: 'Jhenaidah Sadar', bn: 'ঝিনাইদহ সদর' },
          { value: 'Harinakunda', bn: 'হরিণাকুণ্ডু' },
          { value: 'Kaliganj', bn: 'কালীগঞ্জ' },
          { value: 'Kotchandpur', bn: 'কোটচাঁদপুর' },
          { value: 'Maheshpur', bn: 'মহেশপুর' },
          { value: 'Shailkupa', bn: 'শৈলকুপা' },
        ],
      },
      {
        value: 'Chuadanga',
        bn: 'চুয়াডাঙ্গা',
        upazilas: [
          { value: 'Chuadanga Sadar', bn: 'চুয়াডাঙ্গা সদর' },
          { value: 'Alamdanga', bn: 'আলমডাঙ্গা' },
          { value: 'Damurhuda', bn: 'দামুড়হুদা' },
          { value: 'Jibannagar', bn: 'জীবননগর' },
        ],
      },
      {
        value: 'Magura',
        bn: 'মাগুরা',
        upazilas: [
          { value: 'Magura Sadar', bn: 'মাগুরা সদর' },
          { value: 'Mohammadpur', bn: 'মহম্মদপুর' },
          { value: 'Shalikha', bn: 'শালিখা' },
          { value: 'Sreepur', bn: 'শ্রীপুর' },
        ],
      },
      {
        value: 'Meherpur',
        bn: 'মেহেরপুর',
        upazilas: [
          { value: 'Meherpur Sadar', bn: 'মেহেরপুর সদর' },
          { value: 'Gangni', bn: 'গাংনী' },
          { value: 'Mujibnagar', bn: 'মুজিবনগর' },
        ],
      },
      {
        value: 'Narail',
        bn: 'নড়াইল',
        upazilas: [
          { value: 'Narail Sadar', bn: 'নড়াইল সদর' },
          { value: 'Kalia', bn: 'কালিয়া' },
          { value: 'Lohagara', bn: 'লোহাগড়া' },
        ],
      },
    ],
  },
  {
    value: 'Barishal',
    bn: 'বরিশাল',
    districts: [
      {
        value: 'Barishal',
        bn: 'বরিশাল',
        upazilas: [
          { value: 'Barishal Sadar', bn: 'বরিশাল সদর' },
          { value: 'Agailjhara', bn: 'আগৈলঝাড়া' },
          { value: 'Babuganj', bn: 'বাবুগঞ্জ' },
          { value: 'Bakerganj', bn: 'বাকেরগঞ্জ' },
          { value: 'Banaripara', bn: 'বানারীপাড়া' },
          { value: 'Gaurnadi', bn: 'গৌরনদী' },
          { value: 'Hizla', bn: 'হিজলা' },
          { value: 'Mehendiganj', bn: 'মেহেন্দিগঞ্জ' },
          { value: 'Muladi', bn: 'মুলাদী' },
          { value: 'Wazirpur', bn: 'উজিরপুর' },
        ],
      },
      {
        value: 'Bhola',
        bn: 'ভোলা',
        upazilas: [
          { value: 'Bhola Sadar', bn: 'ভোলা সদর' },
          { value: 'Burhanuddin', bn: 'বোরহানউদ্দিন' },
          { value: 'Char Fasson', bn: 'চরফ্যাশন' },
          { value: 'Daulatkhan', bn: 'দৌলতখান' },
          { value: 'Lalmohan', bn: 'লালমোহন' },
          { value: 'Manpura', bn: 'মনপুরা' },
          { value: 'Tazumuddin', bn: 'তজুমদ্দিন' },
        ],
      },
      {
        value: 'Patuakhali',
        bn: 'পটুয়াখালী',
        upazilas: [
          { value: 'Patuakhali Sadar', bn: 'পটুয়াখালী সদর' },
          { value: 'Bauphal', bn: 'বাউফল' },
          { value: 'Dashmina', bn: 'দশমিনা' },
          { value: 'Dumki', bn: 'দুমকী' },
          { value: 'Galachipa', bn: 'গলাচিপা' },
          { value: 'Kalapara', bn: 'কলাপাড়া' },
          { value: 'Mirzaganj', bn: 'মির্জাগঞ্জ' },
          { value: 'Rangabali', bn: 'রাঙ্গাবালী' },
        ],
      },
      {
        value: 'Pirojpur',
        bn: 'পিরোজপুর',
        upazilas: [
          { value: 'Pirojpur Sadar', bn: 'পিরোজপুর সদর' },
          { value: 'Bhandaria', bn: 'ভান্ডারিয়া' },
          { value: 'Kawkhali', bn: 'কাউখালী' },
          { value: 'Mathbaria', bn: 'মঠবাড়িয়া' },
          { value: 'Nazirpur', bn: 'নাজিরপুর' },
          { value: 'Nesarabad', bn: 'নেছারাবাদ' },
        ],
      },
      {
        value: 'Barguna',
        bn: 'বরগুনা',
        upazilas: [
          { value: 'Barguna Sadar', bn: 'বরগুনা সদর' },
          { value: 'Amtali', bn: 'আমতলী' },
          { value: 'Bamna', bn: 'বামনা' },
          { value: 'Betagi', bn: 'বেতাগী' },
          { value: 'Patharghata', bn: 'পাথরঘাটা' },
          { value: 'Taltali', bn: 'তালতলী' },
        ],
      },
      {
        value: 'Jhalokati',
        bn: 'ঝালকাঠি',
        upazilas: [
          { value: 'Jhalokati Sadar', bn: 'ঝালকাঠি সদর' },
          { value: 'Kathalia', bn: 'কাঁঠালিয়া' },
          { value: 'Nalchity', bn: 'নলছিটি' },
          { value: 'Rajapur', bn: 'রাজাপুর' },
        ],
      },
    ],
  },
  {
    value: 'Sylhet',
    bn: 'সিলেট',
    districts: [
      {
        value: 'Sylhet',
        bn: 'সিলেট',
        upazilas: [
          { value: 'Sylhet Sadar', bn: 'সিলেট সদর' },
          { value: 'Balaganj', bn: 'বালাগঞ্জ' },
          { value: 'Beanibazar', bn: 'বিয়ানীবাজার' },
          { value: 'Bishwanath', bn: 'বিশ্বনাথ' },
          { value: 'Companiganj', bn: 'কোম্পানীগঞ্জ' },
          { value: 'Fenchuganj', bn: 'ফেঞ্চুগঞ্জ' },
          { value: 'Golapganj', bn: 'গোলাপগঞ্জ' },
          { value: 'Gowainghat', bn: 'গোয়াইনঘাট' },
          { value: 'Jaintiapur', bn: 'জৈন্তাপুর' },
          { value: 'Kanaighat', bn: 'কানাইঘাট' },
          { value: 'Zakiganj', bn: 'জকিগঞ্জ' },
        ],
      },
      {
        value: 'Moulvibazar',
        bn: 'মৌলভীবাজার',
        upazilas: [
          { value: 'Moulvibazar Sadar', bn: 'মৌলভীবাজার সদর' },
          { value: 'Barlekha', bn: 'বড়লেখা' },
          { value: 'Juri', bn: 'জুড়ী' },
          { value: 'Kamalganj', bn: 'কমলগঞ্জ' },
          { value: 'Kulaura', bn: 'কুলাউড়া' },
          { value: 'Rajnagar', bn: 'রাজনগর' },
          { value: 'Sreemangal', bn: 'শ্রীমঙ্গল' },
        ],
      },
      {
        value: 'Habiganj',
        bn: 'হবিগঞ্জ',
        upazilas: [
          { value: 'Habiganj Sadar', bn: 'হবিগঞ্জ সদর' },
          { value: 'Ajmiriganj', bn: 'আজমিরীগঞ্জ' },
          { value: 'Bahubal', bn: 'বাহুবল' },
          { value: 'Baniyachong', bn: 'বানিয়াচং' },
          { value: 'Chunarughat', bn: 'চুনারুঘাট' },
          { value: 'Lakhai', bn: 'লাখাই' },
          { value: 'Madhabpur', bn: 'মাধবপুর' },
          { value: 'Nabiganj', bn: 'নবীগঞ্জ' },
        ],
      },
      {
        value: 'Sunamganj',
        bn: 'সুনামগঞ্জ',
        upazilas: [
          { value: 'Sunamganj Sadar', bn: 'সুনামগঞ্জ সদর' },
          { value: 'Bishwamvarpur', bn: 'বিশ্বম্ভরপুর' },
          { value: 'Chhatak', bn: 'ছাতক' },
          { value: 'Derai', bn: 'দিরাই' },
          { value: 'Dharmapasha', bn: 'ধর্মপাশা' },
          { value: 'Dowarabazar', bn: 'দোয়ারাবাজার' },
          { value: 'Jagannathpur', bn: 'জগন্নাথপুর' },
          { value: 'Jamalganj', bn: 'জামালগঞ্জ' },
          { value: 'Sullah', bn: 'শাল্লা' },
          { value: 'Tahirpur', bn: 'তাহিরপুর' },
        ],
      },
    ],
  },
  {
    value: 'Mymensingh',
    bn: 'ময়মনসিংহ',
    districts: [
      {
        value: 'Mymensingh',
        bn: 'ময়মনসিংহ',
        upazilas: [
          { value: 'Mymensingh Sadar', bn: 'ময়মনসিংহ সদর' },
          { value: 'Bhaluka', bn: 'ভালুকা' },
          { value: 'Dhobaura', bn: 'ধোবাউড়া' },
          { value: 'Fulbaria', bn: 'ফুলবাড়ীয়া' },
          { value: 'Gaffargaon', bn: 'গফরগাঁও' },
          { value: 'Gauripur', bn: 'গৌরীপুর' },
          { value: 'Haluaghat', bn: 'হালুয়াঘাট' },
          { value: 'Ishwarganj', bn: 'ঈশ্বরগঞ্জ' },
          { value: 'Muktagachha', bn: 'মুক্তাগাছা' },
          { value: 'Nandail', bn: 'নান্দাইল' },
          { value: 'Phulpur', bn: 'ফুলপুর' },
          { value: 'Trishal', bn: 'ত্রিশাল' },
        ],
      },
      {
        value: 'Jamalpur',
        bn: 'জামালপুর',
        upazilas: [
          { value: 'Jamalpur Sadar', bn: 'জামালপুর সদর' },
          { value: 'Baksiganj', bn: 'বকশীগঞ্জ' },
          { value: 'Dewanganj', bn: 'দেওয়ানগঞ্জ' },
          { value: 'Islampur', bn: 'ইসলামপুর' },
          { value: 'Madarganj', bn: 'মাদারগঞ্জ' },
          { value: 'Melandaha', bn: 'মেলান্দহ' },
          { value: 'Sarishabari', bn: 'সরিষাবাড়ী' },
        ],
      },
      {
        value: 'Netrokona',
        bn: 'নেত্রকোণা',
        upazilas: [
          { value: 'Netrokona Sadar', bn: 'নেত্রকোণা সদর' },
          { value: 'Atpara', bn: 'আটপাড়া' },
          { value: 'Barhatta', bn: 'বারহাট্টা' },
          { value: 'Durgapur', bn: 'দুর্গাপুর' },
          { value: 'Kalmakanda', bn: 'কলমাকান্দা' },
          { value: 'Kendua', bn: 'কেন্দুয়া' },
          { value: 'Khaliajuri', bn: 'খালিয়াজুরী' },
          { value: 'Madan', bn: 'মদন' },
          { value: 'Mohanganj', bn: 'মোহনগঞ্জ' },
          { value: 'Purbadhala', bn: 'পূর্বধলা' },
        ],
      },
      {
        value: 'Sherpur',
        bn: 'শেরপুর',
        upazilas: [
          { value: 'Sherpur Sadar', bn: 'শেরপুর সদর' },
          { value: 'Jhenaigati', bn: 'ঝিনাইগাতী' },
          { value: 'Nakla', bn: 'নকলা' },
          { value: 'Nalitabari', bn: 'নালিতাবাড়ী' },
          { value: 'Sreebardi', bn: 'শ্রীবরদী' },
        ],
      },
    ],
  },
];

// Curated Post Office presets by Upazila (focused on Thakurgaon / Ranishankail and major local areas)
const POST_OFFICES_BY_UPAZILA: Record<string, BdLocationOption[]> = {
  Ranishankail: [
    { value: 'Kadihat', bn: 'কাদিহাট' },
    { value: 'No. 1 Dharmagarh', bn: '১নং ধর্মগড়' },
    { value: 'Ranishankail', bn: 'রানীসংকৈল' },
    { value: 'Nekmarad', bn: 'নেকমরদ' },
    { value: 'Dharmagarh', bn: 'ধর্মগড়' },
    { value: 'Kashipur', bn: 'কাশিপুর' },
    { value: 'Lehemba', bn: 'লেহেম্বা' },
    { value: 'Bachor', bn: 'বাচোর' },
    { value: 'Ratore', bn: 'রাতোর' },
    { value: 'Hossainpur', bn: 'হোসেনপুর' },
    { value: 'Nanduar', bn: 'নন্দুয়ার' },
    { value: 'Jagdal', bn: 'জগদল' },
  ],
  'Thakurgaon Sadar': [
    { value: 'Thakurgaon Sadar', bn: 'ঠাকুরগাঁও সদর' },
    { value: 'Ruhia', bn: 'রুহিয়া' },
    { value: 'Shibganj', bn: 'শিবগঞ্জ' },
    { value: 'Gareya', bn: 'গড়েয়া' },
    { value: 'Akcha', bn: 'আকচা' },
    { value: 'Salandar', bn: 'সালন্দর' },
    { value: 'Begunbari', bn: 'বেগুনবাড়ী' },
  ],
  Baliadangi: [
    { value: 'Baliadangi', bn: 'বালিয়াডাঙ্গী' },
    { value: 'Lahiri', bn: 'লাহিড়ী' },
    { value: 'Kalmegh', bn: 'কালমেঘ' },
    { value: 'Charol', bn: 'চাড়োল' },
  ],
  Haripur: [
    { value: 'Haripur', bn: 'হরিপুর' },
    { value: 'Jadurani', bn: 'যাদুরানী' },
    { value: 'Kathaldangi', bn: 'কাঁঠালডাঙ্গী' },
    { value: 'Bakua', bn: 'বকুয়া' },
  ],
  Pirganj: [
    { value: 'Pirganj', bn: 'পীরগঞ্জ' },
    { value: 'Jaburhat', bn: 'জাবরহাট' },
    { value: 'Bhomradaha', bn: 'ভোমরাদহ' },
    { value: 'Kosharaniganj', bn: 'কোষারাণীগঞ্জ' },
  ],
};

// Curated Village / Area presets by Post Office (or Upazila fallback)
const VILLAGES_BY_POST_OFFICE: Record<string, BdLocationOption[]> = {
  Kadihat: [
    { value: 'Kadihat', bn: 'কাদিহাট' },
    { value: 'No. 1 Dharmagarh', bn: '১নং ধর্মগড়' },
    { value: 'Dharmagarh', bn: 'ধর্মগড়' },
    { value: 'Bhabanipur', bn: 'ভবানীপুর' },
    { value: 'Cheprahari', bn: 'চেপড়াহাড়ী' },
    { value: 'Laxmipur', bn: 'লক্ষ্মীপুর' },
    { value: 'Bishnupur', bn: 'বিষ্ণুপুর' },
    { value: 'Shalbon', bn: 'শালবন' },
  ],
  'No. 1 Dharmagarh': [
    { value: 'No. 1 Dharmagarh', bn: '১নং ধর্মগড়' },
    { value: 'Kadihat', bn: 'কাদিহাট' },
    { value: 'Dharmagarh Bazar', bn: 'ধর্মগড় বাজার' },
    { value: 'Bhabanipur', bn: 'ভবানীপুর' },
    { value: 'Shahanabad', bn: 'শাহানাবাদ' },
    { value: 'Moshidpur', bn: 'মসজিদপুর' },
  ],
  Ranishankail: [
    { value: 'Ranishankail Bazar', bn: 'রানীসংকৈল বাজার' },
    { value: 'Shibdighi', bn: 'শিবদিঘী' },
    { value: 'Vandar', bn: 'ভান্ডার' },
    { value: 'Pouroshova', bn: 'পৌরসভা' },
    { value: 'Mahalbari', bn: 'মহলবাড়ী' },
  ],
  Nekmarad: [
    { value: 'Nekmarad', bn: 'নেকমরদ' },
    { value: 'Bhabanipur', bn: 'ভবানীপুর' },
    { value: 'Ghongra', bn: 'ঘংড়া' },
    { value: 'Bamonbari', bn: 'বামনবাড়ী' },
  ],
  Dharmagarh: [
    { value: 'No. 1 Dharmagarh', bn: '১নং ধর্মগড়' },
    { value: 'Kadihat', bn: 'কাদিহাট' },
    { value: 'Dharmagarh', bn: 'ধর্মগড়' },
    { value: 'Cheprahari', bn: 'চেপড়াহাড়ী' },
  ],
};

export function getDistrictsForDivision(division: string): BdDistrictSpec[] {
  const found = BD_DIVISIONS.find((d) => d.value === division);
  return found ? found.districts : [];
}

export function getUpazilasForDistrict(division: string, district: string): BdLocationOption[] {
  const districts = getDistrictsForDivision(division);
  const found = districts.find((d) => d.value === district);
  return found ? found.upazilas : [];
}

export function getPostOfficesForUpazila(upazila: string): BdLocationOption[] {
  if (!upazila) return [];
  if (POST_OFFICES_BY_UPAZILA[upazila]) return POST_OFFICES_BY_UPAZILA[upazila];
  return [
    { value: `${upazila} Sadar`, bn: `${upazila} সদর` },
    { value: `${upazila} Bazar`, bn: `${upazila} বাজার` },
  ];
}

export function getVillagesForPostOffice(postOffice: string, upazila: string): BdLocationOption[] {
  if (postOffice && VILLAGES_BY_POST_OFFICE[postOffice]) {
    return VILLAGES_BY_POST_OFFICE[postOffice];
  }
  if (upazila === 'Ranishankail') {
    return [
      { value: 'No. 1 Dharmagarh', bn: '১নং ধর্মগড়' },
      { value: 'Kadihat', bn: 'কাদিহাট' },
      { value: 'Dharmagarh', bn: 'ধর্মগড়' },
      { value: 'Ranishankail', bn: 'রানীসংকৈল' },
      { value: 'Nekmarad', bn: 'নেকমরদ' },
    ];
  }
  if (postOffice) {
    return [
      { value: postOffice, bn: postOffice },
      { value: `${postOffice} Bazar`, bn: `${postOffice} বাজার` },
    ];
  }
  return [];
}

export function createEmptyAddress(): StructuredAddress {
  return {
    division: '',
    district: '',
    upazila: '',
    postOffice: '',
    village: '',
  };
}

export function normalizeStructuredAddress(addr?: Partial<StructuredAddress> | null): StructuredAddress {
  return {
    division: String(addr?.division || '').trim(),
    district: String(addr?.district || '').trim(),
    upazila: String(addr?.upazila || '').trim(),
    postOffice: String(addr?.postOffice || '').trim(),
    village: String(addr?.village || '').trim(),
  };
}

export function hasAddressData(addr?: Partial<StructuredAddress> | null): boolean {
  if (!addr) return false;
  return Boolean(
    addr.division?.trim() ||
      addr.district?.trim() ||
      addr.upazila?.trim() ||
      addr.postOffice?.trim() ||
      addr.village?.trim()
  );
}

export function formatStructuredAddress(addr?: Partial<StructuredAddress> | null): string {
  if (!addr) return '';
  const parts = [
    addr.village?.trim(),
    addr.postOffice?.trim() ? `P.O: ${addr.postOffice.trim()}` : '',
    addr.upazila?.trim(),
    addr.district?.trim(),
    addr.division?.trim() ? `${addr.division.trim()} Division` : '',
  ].filter(Boolean);
  return parts.join(', ');
}
