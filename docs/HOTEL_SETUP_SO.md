# HotelHub — sida hotel loo bilaabo

## 1. Diiwaangelinta hotelka

Lacagta iyo aagga saacadda si toos ah ayaa loo dejiyey. Geli boqolkiiba canshuurta hotelka. Haddii canshuur jirin, geli 0.

1. **Register Business** ka geli shirkadda, koodhka, hotelka koowaad iyo canshuurta. Hubi lacagta iyo aagga saacadda. Haddii shirkaddu hore u jirto, hotel cusub ka samee **Settings → Hotels → Add hotel**.
2. Geli xogta milkiilaha. **Monitoring** wuxuu siinayaa awood uu xogta ku arko. Haddii aad fasax u leedahay, **Managing** ama **Custom** ayaa ku daraya hawlo uu ka qaban karo hotelka koowaad. Hubi oggolaanshaha ka hor kaydinta.
3. Ka dooro hotelka **Continue setup** ama **Manage**. Dooro sababta sida **Initial setup**, kadibna riix **Enter hotel**. Qoraal waa khasab keliya markaad doorato **Other**. Guji **Exit hotel** markaad dhammayso.
4. Ka eeg **Administration → Modules** adeegyada shaqaynaya. **Roles** ka hubi waxa qofka loo oggolaanayo. Haddii shaqadu hore u jirto, isla doorkaas isticmaal.
5. **Team → Add member** ku dar qofka. Haddii uu hore u lahaa akoon, raadi magaciisa ama emailkiisa oo dooro **Manage access**.
6. **Assign role** ka dooro shaqada iyo hotelka. Hubi magaca, emailka iyo hotelka ka hor kaydinta. **All hotels** wuxuu u baahan yahay xaqiijin dheeraad ah.
7. **What this person can do** ka hubi hawlaha uu qofku ka qaban karo hotelka la doortay. **Revoke** wuxuu ka saarayaa hal xil. **Deactivate** wuxuu joojinayaa gelitaanka shirkadda oo dhan.

## 2. Dejinta qolalka

1. Hubi magaca hotelka kore. Gal akoon loo oggol yahay inuu abuuro qolal.
2. **Room board → Room type** geli nooca, qiimaha habeenkii iyo tirada ugu badan ee qof ee hal qol qaadi karo. Tusaale ahaan, Standard oo capacity-gu yahay 2 wuxuu qaadi karaa laba qof. **Add multiple rooms** ka geli ilaa 100 lambar oo hakad kala saarayo, sida 101, 102, 103. Haddii lambar jiro, wax qol ah laguma dari doono.
3. **Add room** ku dar lambarka qolka iyo nooca. Ku celi qol kasta. Hubi inuu yahay **Vacant** iyo **Clean**.
4. **Tariffs** ku qor qiime gaar ah haddii loo baahdo. Maalmaha kale waxaa shaqaynaya qiimaha aasaasiga ah.
   - Hal nooc oo qol ah, guji **Set price**, geli qiimaha habeenkii, taariikhda iyo sababta. Haddii ay tahay hal habeen, ka tag taariikhda dhammaadka oo bannaan.
   - **CSV example** waa tababar. Haddii aad rabto inaad soo geliso qiimayaal badan, maamulka ka codso oggolaanshaha `rates.import` ee hoteelka.
   - Guji **Import CSV** kadib **Download template**. Ka saar safafka aanad u baahnayn. Geli **rate** sida 2500.50. Ha beddelin magaca qolka, aqoonsiga, lacagta ama koodhka hoteelka.
   - **effective_from** waa habeenka ugu horreeya. **effective_to** kuma jiro qiimaha cusub. Tusaale ahaan, 24-ka ilaa 26-ka waa laba habeen oo keliya, 24-ka iyo 25-ka.
   - Kaydi CSV UTF-8, dooro faylka oo guji **Validate & preview**. Hubi qiimayaasha, qor sababta, kadib guji **Review changes** iyo **Confirm import**. Qiimaha ballamihii hore isma beddelayo.

## 3. Soo dhaweynta iyo bixitaanka

1. **Guests** ka raadi martida ka hor diiwaangelin cusub. **Reservations → New reservation** ka dooro taariikhaha, tirada dadka, qolka iyo martida.
2. Dooro **Flexible** keliya marka martidu oggolaatay kordhin habeenle ah. Markay timaaddo, hubi qolka iyo qiimaha ka hor **Check in**.
3. **Stay Management** ka eeg **Due today** iyo **Overdue** maalin kasta. Qolkii martidu ku jirto wuu sii xannibnaanayaa ilaa checkout.
4. **Guest accounts → Payment** ka diiwaangeli lacag dhab ahaan la qabtay. Hubi habka iyo qadarka. Tixraacu waa ikhtiyaari. Bank iyo Mobile waa diiwaangelin gacanta ah.
5. Marka xisaabtu eber noqoto oo martidu baxdo, samee **Check out**. Ka dib **Housekeeping → Assign → Start cleaning → Mark clean**.

## 4. Xiritaanka maalinta

**Night audit** ka hubi taariikhda xisaabta, imaanshaha iyo bixitaanka aan la dhammayn, iyo kharashka la filayo. Haddii maalmo kaa maqnaadaan, hubi habeenadii dhab ahaan la joogay. Ha xirin maalin si aad taariikhda keliya u beddesho.

Kadib saqda dhexe, qofka loo oggol yahay ayaa dooran kara **Close business date**. Ka hubi **Reports** lacagta la dallacay iyo lacagta la qabtay si kala gaar ah.
